import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ACCOUNT_TYPES, NOTIFICATION_BANK_NAMES, NOTIFICATION_BANKS, accountsContract } from '@ft/shared-contracts';
import { ACCOUNT_ICON_NAMES, defaultAppearance } from '@/components/appearance/appearance';
import { AppearanceIcon } from '@/components/appearance/appearance-icon';
import { ColorPicker, IconPicker } from '@/components/appearance/appearance-picker';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCurrencies } from '@/features/currencies/queries';
import { useProfile } from '@/features/profile/queries';
import { DeleteAccountDialog } from './delete-account-dialog';
import { useSaveAccount, useSetAccountArchived, type Account } from './queries';

// archived is the form's own, not the body's: archiving is a route of its own, and saved as one.
const accountFormSchema = accountsContract.create.body.extend({
  name: z.string().trim().min(1).max(120),
  type: z.enum(ACCOUNT_TYPES),
  isIncludedInBalance: z.boolean(),
  notificationBank: z.enum(NOTIFICATION_BANKS).nullable(),
  // The box as typed: empty for any of the bank's cards.
  notificationCard: z.string().trim().regex(/^(?:\d{2,4})?$/),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  archived: z.boolean(),
});

type AccountFormValues = z.infer<typeof accountFormSchema>;

// A select's items can't have an empty value, so "no bank" needs one of its own.
const NO_NOTIFICATION_BANK = 'none';

interface AccountDialogProps {
  groupId: string;
  // The account to edit; absent to create one.
  account?: Account;
  // How many accounts the group has, to suggest the next palette color for a new one.
  accountCount?: number;
  // Whether the caller may delete the account being edited.
  canDelete?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AccountDialog({
  groupId,
  account,
  accountCount = 0,
  canDelete = false,
  open,
  onOpenChange,
}: AccountDialogProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { t } = useTranslation();
  const currencies = useCurrencies();
  const profile = useProfile();
  const saveAccount = useSaveAccount(groupId);
  const setArchived = useSetAccountArchived(groupId);
  const form = useForm<AccountFormValues>({ resolver: zodResolver(accountFormSchema) });
  const errors = form.formState.errors;
  const [previewName, previewIcon, previewColor, archived, notificationBank] = useWatch({
    control: form.control,
    name: ['name', 'icon', 'color', 'archived', 'notificationBank'],
  });

  // Reset on every open, so the form never shows what was typed into a previous, cancelled one.
  useEffect(() => {
    if (open) {
      form.reset(
        account
          ? {
              name: account.name,
              type: account.type,
              currencyId: account.currencyId,
              isIncludedInBalance: account.isIncludedInBalance,
              notificationBank: account.notificationBank,
              notificationCard: account.notificationCard ?? '',
              icon: account.icon,
              color: account.color,
              archived: account.archived,
            }
          : {
              name: '',
              type: 'regular',
              currencyId: profile.data?.mainCurrencyId ?? currencies.data?.[0]?.id ?? 1,
              isIncludedInBalance: true,
              notificationBank: null,
              notificationCard: '',
              archived: false,
              ...defaultAppearance(undefined, accountCount, 'wallet'),
            },
      );
    }
  }, [open, account, accountCount, form, profile.data, currencies.data]);

  const onSubmit = form.handleSubmit(async ({ archived, notificationCard, ...fields }) => {
    // Digits mean a card only for a bank's notifications; an empty box is any of its cards.
    const body = { ...fields, notificationCard: fields.notificationBank !== null && notificationCard !== '' ? notificationCard : null };
    try {
      await saveAccount.mutateAsync({ accountId: account?.id, body });
      // Its own request, after the fields and only when the checkbox moved: the account has to
      // exist to be put away, and saving the rest is what the dialog is mostly for.
      if (account && archived !== account.archived) {
        await setArchived.mutateAsync({ accountId: account.id, archived });
      }
      onOpenChange(false);
    } catch {
      form.setError('root', { message: t('errors.generic') });
    }
  });

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(account ? 'accounts.edit' : 'accounts.new')}</DialogTitle>
          </DialogHeader>
          {/* How the account will look in lists, as it's being edited. */}
          <div className="flex items-center gap-3 rounded-lg bg-muted/50 px-3 py-2" aria-hidden>
            <AppearanceIcon icon={previewIcon} color={previewColor} fallbackIcon="wallet" />
            <span className="truncate font-medium">{previewName?.trim() || t('accounts.name')}</span>
          </div>
          <form onSubmit={onSubmit} noValidate>
            <FieldGroup>
              {errors.root?.message && (
                <Alert variant="destructive">
                  <AlertDescription>{errors.root.message}</AlertDescription>
                </Alert>
              )}
              <Field data-invalid={!!errors.name}>
                <FieldLabel htmlFor="account-name">{t('accounts.name')}</FieldLabel>
                <Input id="account-name" aria-invalid={!!errors.name} {...form.register('name')} />
                <FieldError errors={[errors.name]} />
              </Field>
              <Field>
                <FieldLabel htmlFor="account-type">{t('accounts.type')}</FieldLabel>
                <Controller
                  control={form.control}
                  name="type"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="account-type" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ACCOUNT_TYPES.map((type) => (
                          <SelectItem key={type} value={type}>
                            {t(`accounts.types.${type}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="account-currency">{t('accounts.currency')}</FieldLabel>
                <Controller
                  control={form.control}
                  name="currencyId"
                  render={({ field }) => (
                    // Fixed after creation: existing transactions were recorded in this currency.
                    <Select
                      value={field.value === undefined ? undefined : String(field.value)}
                      onValueChange={(value) => field.onChange(Number(value))}
                      disabled={!!account}
                    >
                      <SelectTrigger id="account-currency" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {currencies.data?.map((currency) => (
                          <SelectItem key={currency.id} value={String(currency.id)}>
                            {currency.code} — {currency.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
              <Controller
                control={form.control}
                name="isIncludedInBalance"
                render={({ field }) => (
                  // An archived account is out of the total whatever this says, so while the box
                  // below is ticked this one shows that and stops taking answers. The stored value
                  // is left alone underneath, to be what it was when the account comes back.
                  <Field orientation="horizontal">
                    <Checkbox
                      id="account-included"
                      checked={field.value && !archived}
                      disabled={archived}
                      onCheckedChange={(checked) => field.onChange(checked === true)}
                    />
                    <FieldContent>
                      <FieldLabel htmlFor="account-included">{t('accounts.includedInBalance')}</FieldLabel>
                      <FieldDescription>
                        {t(archived ? 'accounts.includedInBalanceArchived' : 'accounts.includedInBalanceDescription')}
                      </FieldDescription>
                    </FieldContent>
                  </Field>
                )}
              />
              {account && (
                <Controller
                  control={form.control}
                  name="archived"
                  render={({ field }) => (
                    <Field orientation="horizontal">
                      <Checkbox
                        id="account-archived"
                        checked={field.value}
                        onCheckedChange={(checked) => field.onChange(checked === true)}
                      />
                      <FieldContent>
                        <FieldLabel htmlFor="account-archived">{t('accounts.archivedAccount')}</FieldLabel>
                        <FieldDescription>{t('accounts.archivedAccountDescription')}</FieldDescription>
                      </FieldContent>
                    </Field>
                  )}
                />
              )}
              <Field>
                <FieldLabel htmlFor="account-notification-bank">{t('accounts.notificationBank')}</FieldLabel>
                <Controller
                  control={form.control}
                  name="notificationBank"
                  render={({ field }) => (
                    <Select
                      value={field.value ?? NO_NOTIFICATION_BANK}
                      onValueChange={(value) => {
                        field.onChange(value === NO_NOTIFICATION_BANK ? null : value);
                        // No bank, no card: the box goes with the bank, and so does what was in it.
                        if (value === NO_NOTIFICATION_BANK) {
                          form.setValue('notificationCard', '');
                        }
                      }}
                    >
                      <SelectTrigger id="account-notification-bank" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_NOTIFICATION_BANK}>{t('accounts.notificationBankNone')}</SelectItem>
                        {NOTIFICATION_BANKS.map((bank) => (
                          <SelectItem key={bank} value={bank}>
                            {NOTIFICATION_BANK_NAMES[bank]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldDescription>{t('accounts.notificationBankDescription')}</FieldDescription>
              </Field>
              {notificationBank && (
                <Field data-invalid={!!errors.notificationCard}>
                  <FieldLabel htmlFor="account-notification-card">{t('accounts.notificationCard')}</FieldLabel>
                  <Input
                    id="account-notification-card"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    className="w-24"
                    aria-invalid={!!errors.notificationCard}
                    {...form.register('notificationCard')}
                  />
                  <FieldDescription>{t('accounts.notificationCardDescription')}</FieldDescription>
                  <FieldError errors={[errors.notificationCard]} />
                </Field>
              )}
              <Field>
                <FieldLabel htmlFor="account-color">{t('accounts.color')}</FieldLabel>
                <Controller
                  control={form.control}
                  name="color"
                  render={({ field }) => (
                    <ColorPicker id="account-color" label={t('accounts.color')} value={field.value} onChange={field.onChange} />
                  )}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="account-icon">{t('accounts.icon')}</FieldLabel>
                <Controller
                  control={form.control}
                  name="icon"
                  render={({ field }) => (
                    <IconPicker
                      id="account-icon"
                      label={t('accounts.icon')}
                      names={ACCOUNT_ICON_NAMES}
                      value={field.value}
                      color={previewColor}
                      onChange={field.onChange}
                    />
                  )}
                />
              </Field>
            </FieldGroup>
            <DialogFooter className="mt-6">
              {account && canDelete && (
                <Button type="button" variant="destructive" className="sm:mr-auto" onClick={() => setConfirmingDelete(true)}>
                  {t('common.delete')}
                </Button>
              )}
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {account && (
        <DeleteAccountDialog
          groupId={groupId}
          account={account}
          open={confirmingDelete}
          onOpenChange={setConfirmingDelete}
          onDeleted={() => onOpenChange(false)}
        />
      )}
    </>
  );
}
