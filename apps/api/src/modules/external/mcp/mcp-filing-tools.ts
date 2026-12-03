import { HttpException, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { Category, CategoryRule } from '@ft/api-database';
import { categoryRulePatternSchema } from '@ft/shared-contracts';
import { CategoryRulesService } from '../../ledger/category-rules/category-rules.service';
import { TransactionsService } from '../../ledger/transactions/transactions.service';
import { ExternalLookupService } from '../external-lookup.service';
import { ExternalTransactionsService } from '../external-transactions.service';
import { ruleFor } from '../notifications/category-by-rules';
import { transactionDescriber } from './mcp-describe';
import {
  ADDS,
  CHANGES,
  DELETES,
  READS,
  ToolInputError,
  can,
  findByNameOrId,
  idOrName,
  toolHandler,
  type McpContext,
  type ToolRegistry,
} from './mcp-tool';

// How many transactions one call files: a page of search_transactions' at most.
const MAX_FILED = 200;

const ruleTextArg = categoryRulePatternSchema.describe(
  'Text the shop\'s name contains, as a bank notification gives the name, like "Silpo" or "MONO*KHARIAKOVA"',
);
const ruleArg = z.string().describe('The rule: its id, or its text');

/**
 * The MCP endpoint's tools for what goes in which category: filing transactions themselves, those
 * that already happened included, and the group's category rules, which file what bank
 * notifications record from now on.
 *
 * Filing a transaction that already happened is the one change to one an assistant may make, and
 * only with a scope of its own (filing:update): a category is no part of any balance, while the
 * amount, date and accounts stay what the person reconciles the history against. A transfer has no
 * category to file under.
 */
@Injectable()
export class McpFilingTools {
  private readonly tool = toolHandler(new Logger('McpTools'));

  constructor(
    private readonly external: ExternalTransactionsService,
    private readonly transactions: TransactionsService,
    private readonly rules: CategoryRulesService,
    private readonly lookup: ExternalLookupService,
  ) {}

  register(server: ToolRegistry, context: McpContext): void {
    if (can(context, 'filing:update')) {
      this.categorizeTransactions(server, context);
    }
    if (can(context, 'categoryRules:read')) {
      this.listCategoryRules(server, context);
    }
    if (can(context, 'categoryRules:create')) {
      this.addCategoryRule(server, context);
    }
    if (can(context, 'categoryRules:update')) {
      this.updateCategoryRule(server, context);
    }
    if (can(context, 'categoryRules:delete')) {
      this.deleteCategoryRule(server, context);
    }
  }

  private categorizeTransactions(server: ToolRegistry, context: McpContext): void {
    server.registerTool(
      'categorize_transactions',
      {
        title: 'File transactions under a category',
        description:
          'Put expenses and incomes under a category: ones that already happened as well as planned ones. Only the category ' +
          'changes; amounts, dates, accounts and notes stay. Find them with search_transactions (uncategorized: true lists the ' +
          'ones left to file). Every transaction must be of the category\'s type, and none a transfer, or nothing is filed. ' +
          'A category with a currency of its own also gets the amount in it, at the current rate, as the app does. Naming a ' +
          'subcategory as the category files under its parent too.',
        inputSchema: {
          ids: z.array(z.string().uuid()).min(1).max(MAX_FILED).describe(`Up to ${MAX_FILED} transactions, by id`),
          category: z
            .string()
            .nullable()
            .describe('A category or subcategory, by name or id; null takes them out of the category they are in'),
          subcategory: z
            .string()
            .nullable()
            .optional()
            .describe("One of the category's subcategories; left out, a new category drops the subcategory they had"),
        },
        annotations: CHANGES,
      },
      this.tool(async (args) => {
        const { userId, groupId } = context.apiKey;
        const body: Record<string, string | null | undefined> =
          args.category === null ? { categoryId: null } : named('category', args.category);
        if (args.subcategory !== undefined) {
          Object.assign(body, args.subcategory === null ? { subcategoryId: null } : named('subcategory', args.subcategory));
        }

        const filed = [];
        for (const id of new Set(args.ids)) {
          // Also the 404 for a transaction that isn't there.
          const { transaction } = await this.transactions.get(userId, groupId, id);
          if (transaction.type === 'transfer') {
            throw new ToolInputError(`${id} is a transfer, which has no category: nothing was filed`);
          }
          try {
            filed.push(await this.external.update(context.apiKey, id, body));
          } catch (error) {
            // Which one it was, for a call that names many; the change as a whole is rolled back.
            if (error instanceof ToolInputError || (error instanceof HttpException && error.getStatus() < 500)) {
              throw new ToolInputError(`${id}: ${error.message}; nothing was filed`);
            }
            throw error;
          }
        }

        const describe = transactionDescriber({
          accounts: await this.lookup.accountsOf(groupId),
          categories: await this.lookup.categoriesOf(groupId),
          series: await this.lookup.seriesOf(groupId),
          currencies: context.currencies,
          timeZone: context.timeZone,
          now: new Date(),
        });
        return { filed: filed.map(describe) };
      }),
    );
  }

  private listCategoryRules(server: ToolRegistry, context: McpContext): void {
    server.registerTool(
      'list_category_rules',
      {
        title: 'List category rules',
        description:
          "The group's category rules, alphabetically. When a transaction is recorded from a bank notification, it goes in the " +
          "category of the rule whose text the shop's name contains (case, spacing and a Latin or Cyrillic i aside); when " +
          "several do, the longest text wins, and the oldest rule between equals. A rule only files transactions of its " +
          "category's type, and none while its category is archived (archived: true). Rules decide only for what is recorded " +
          'next: what is in the app already stays where it is. With shop, the answer also says which rule would file a ' +
          'payment to it.',
        inputSchema: {
          shop: z.string().optional().describe("A shop's name, as a notification gives it: which rule, if any, would file it"),
          type: z.enum(['expense', 'income']).optional().describe('With shop: what kind of transaction; expense when left out'),
        },
        annotations: READS,
      },
      this.tool(async (args) => {
        const { userId, groupId } = context.apiKey;
        const rules = await this.rules.list(userId, groupId);
        const categories = await this.lookup.categoriesOf(groupId);
        const answer: Record<string, unknown> = { rules: rules.map((rule) => describeRule(rule, categories)) };
        if (args.shop !== undefined) {
          const by = ruleFor(rules, categories, args.type ?? 'expense', args.shop);
          answer.shop = { name: args.shop, filedBy: by ? describeRule(by.rule, categories) : null };
        }
        return answer;
      }),
    );
  }

  private addCategoryRule(server: ToolRegistry, context: McpContext): void {
    server.registerTool(
      'add_category_rule',
      {
        title: 'Add a category rule',
        description:
          "File what bank notifications record from now on: a transaction whose shop's name contains the text goes in the " +
          'category (a subcategory files under its parent too). One rule per text, case aside. It files nothing already in ' +
          'the app: categorize_transactions does that, where it is offered.',
        inputSchema: {
          text: ruleTextArg,
          category: z.string().describe('A category or subcategory in use, by name or id'),
        },
        annotations: ADDS,
      },
      this.tool(async (args) => {
        const { userId, groupId } = context.apiKey;
        const categories = await this.lookup.categoriesOf(groupId);
        const category = findByNameOrId(categories, args.category, 'category');
        const created = await this.rules.create(userId, groupId, { pattern: args.text, categoryId: category.id });
        return { added: describeRule(created, categories) };
      }),
    );
  }

  private updateCategoryRule(server: ToolRegistry, context: McpContext): void {
    server.registerTool(
      'update_category_rule',
      {
        title: 'Update a category rule',
        description: 'Change the text a category rule looks for, or the category it files under. What it filed already stays.',
        inputSchema: {
          rule: ruleArg,
          text: ruleTextArg.optional(),
          category: z.string().optional().describe('A category or subcategory in use, by name or id'),
        },
        annotations: CHANGES,
      },
      this.tool(async (args) => {
        const { userId, groupId } = context.apiKey;
        if (args.text === undefined && args.category === undefined) {
          throw new ToolInputError('Name at least one thing to change');
        }
        const rule = findRule(await this.rules.list(userId, groupId), args.rule);
        const categories = await this.lookup.categoriesOf(groupId);
        const updated = await this.rules.update(userId, groupId, rule.id, {
          ...(args.text !== undefined && { pattern: args.text }),
          ...(args.category !== undefined && { categoryId: findByNameOrId(categories, args.category, 'category').id }),
        });
        return { updated: describeRule(updated, categories) };
      }),
    );
  }

  private deleteCategoryRule(server: ToolRegistry, context: McpContext): void {
    server.registerTool(
      'delete_category_rule',
      {
        title: 'Delete a category rule',
        description:
          'Delete a category rule: what it filed stays where it is, and what notifications record next is no longer filed by ' +
          'it. Only delete what the person asked to; undo_changes can take it back.',
        inputSchema: { rule: ruleArg },
        annotations: DELETES,
      },
      this.tool(async (args) => {
        const { userId, groupId } = context.apiKey;
        const rule = findRule(await this.rules.list(userId, groupId), args.rule);
        const removed = await this.rules.remove(userId, groupId, rule.id);
        return { deleted: describeRule(removed, await this.lookup.categoriesOf(groupId)) };
      }),
    );
  }
}

/** A rule as an assistant reads it: its text, and the category it files under, by name. */
export function describeRule(rule: CategoryRule, categories: Category[]) {
  const category = categories.find((candidate) => candidate.id === rule.categoryId);
  const parent = category?.parentId ? categories.find((candidate) => candidate.id === category.parentId) : undefined;
  return {
    id: rule.id,
    text: rule.pattern,
    ...(parent ? { category: parent.name, subcategory: category?.name } : { category: category?.name ?? null }),
    ...(category && { type: category.type }),
    // Passed over while so: an archived category, or a subcategory of one, takes nothing new.
    ...((category?.archived || parent?.archived) && { archived: true }),
  };
}

// A rule a call names: by id, or by its text as the app compares texts, case aside.
function findRule(rules: CategoryRule[], value: string): CategoryRule {
  const wanted = value.trim().toLowerCase();
  const found = rules.find((rule) => rule.id === value) ?? rules.find((rule) => rule.pattern.trim().toLowerCase() === wanted);
  if (!found) {
    throw new ToolInputError(idOrName(value).id ? `No category rule has the id ${value}` : `No category rule is for "${value}"`);
  }
  return found;
}

// A category or subcategory as the external API's update body names one.
function named(field: 'category' | 'subcategory', value: string): Record<string, string | undefined> {
  const { id, name } = idOrName(value);
  return { [`${field}Id`]: id, [`${field}Name`]: name };
}
