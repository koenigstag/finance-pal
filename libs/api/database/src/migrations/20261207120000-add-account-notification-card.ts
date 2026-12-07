import type { Migration } from './migration.interface.js';

// Which of a bank's cards an account receives notifications for, by the card's last digits: two
// accounts of one bank in one currency, a debit card and a credit card, are otherwise one place
// for the external API to record them (POST /notifications). Null: any of the bank's cards.
export const addAccountNotificationCard: Migration = {
  name: '20261207120000-add-account-notification-card',

  async up({ context: queryRunner }) {
    await queryRunner.query('ALTER TABLE accounts ADD COLUMN notification_card text');
  },

  async down({ context: queryRunner }) {
    await queryRunner.query('ALTER TABLE accounts DROP COLUMN notification_card');
  },
};
