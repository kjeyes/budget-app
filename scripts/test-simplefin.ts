// Tests SimpleFIN parsing and category guessing with a made-up bank response.
// Usage: npx tsx scripts/test-simplefin.ts [your-transactions.csv]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { learnCategories } from '../shared/categorize';
import { parseTransactionsCsv } from '../shared/csv';
import { convertResponse, decodeSetupToken, parseAccessUrl, type SfResponse } from '../shared/simplefin';

// Setup token = base64 of the claim URL
const claim = 'https://beta-bridge.simplefin.org/simplefin/claim/DEMO123';
assert.equal(decodeSetupToken(Buffer.from(claim).toString('base64') + '\n'), claim);
assert.throws(() => decodeSetupToken('not a token'));

// Access URL -> credentials
assert.deepEqual(parseAccessUrl('https://ab12:cd34@beta-bridge.simplefin.org/simplefin/'), {
  baseUrl: 'https://beta-bridge.simplefin.org/simplefin',
  username: 'ab12',
  password: 'cd34',
});
assert.throws(() => parseAccessUrl('Forbidden'));

const t = (y: number, m: number, d: number) => Math.floor(new Date(y, m - 1, d, 12).getTime() / 1000);
const resp: SfResponse = {
  errors: ['Connection to Capital One may need attention'],
  accounts: [
    {
      id: 'ACT-1',
      name: 'SoFi Checking',
      balance: '1234.56',
      'balance-date': t(2026, 12, 2),
      org: { name: 'SoFi' },
      transactions: [
        { id: 'a', posted: t(2026, 12, 1), amount: '-7.86', description: 'STARBUCKS STORE 12345 NEW ORLEANS LA' },
        { id: 'b', posted: t(2026, 12, 1), amount: '-12.72', description: 'CHICK-FIL-A #01234', payee: 'Chick-fil-A' },
        { id: 'c', posted: t(2026, 12, 2), amount: '-50.00', description: 'Some New Store' },
        { id: 'd', posted: 0, amount: '-3.00', description: 'Pending thing', pending: true },
        { id: 'e', posted: t(2026, 11, 25), amount: '-9.99', description: 'Before sync start' },
        { id: 'f', posted: t(2026, 12, 2), transacted_at: t(2026, 11, 30), amount: '-15.00', description: 'STARBUCKS' },
      ],
    },
  ],
};

const csvFile = process.argv[2];
const history = csvFile ? parseTransactionsCsv(readFileSync(csvFile, 'utf8')).transactions : [];
const learned = learnCategories(history);
const rules = new Map([['some new store', 'shopping']]);
const out = convertResponse(resp, '2026-11-30', rules, learned, 'America/Chicago');

assert.equal(out.accounts[0].balanceCents, 123456);
assert.deepEqual(out.warnings, ['Connection to Capital One may need attention']);
const ids = out.transactions.map((x) => x.id);
assert.deepEqual(ids, ['sf|ACT-1|a', 'sf|ACT-1|b', 'sf|ACT-1|c', 'sf|ACT-1|f'], 'pending and too-old are skipped');
const byId = Object.fromEntries(out.transactions.map((x) => [x.id.split('|')[2], x]));
assert.equal(byId.f.date, '2026-11-30', 'uses the purchase date when given');
assert.equal(byId.c.category, 'shopping');
assert.equal(byId.c.userCategory, true, 'your rules count as your choice');
assert.equal(byId.b.merchant, 'Chick-fil-A', 'prefers the clean payee name');
if (csvFile) {
  assert.equal(byId.a.category, 'dining_drinks', 'learned Starbucks from history');
  assert.equal(byId.b.category, 'dining_drinks', 'learned Chick-fil-A from history');
}
for (const x of out.transactions) console.log(x.date, x.merchant.padEnd(38), x.amountCents, x.category);
console.log('\nAll SimpleFIN tests passed.');
