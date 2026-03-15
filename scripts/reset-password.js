#!/usr/bin/env node
/**
 * reset-password.js — Reset password for any user (admin or parent)
 *
 * Usage:
 *   node scripts/reset-password.js --email "user@example.com" --password "NewPass@2026!"
 *   node scripts/reset-password.js --email "adminpeacemindset.edu.zm@gmail.com" --password "NewAdminPass@1"
 *   node scripts/reset-password.js --list            # list all users
 *
 * Environment:
 *   Requires DATABASE_URL to be set (or .env file in project root / backend/)
 */

require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
require('dotenv').config({ path: require('path').join(__dirname, '../../.env') });

const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

const args = process.argv.slice(2);
const flags = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[i + 1] || true;
}

async function listUsers() {
  const { rows } = await pool.query(
    `SELECT id, name, email, role, must_change_password, created_at
     FROM users ORDER BY role, name`
  );
  console.log('\n📋 All Users:\n');
  console.log('Role'.padEnd(8) + 'Name'.padEnd(25) + 'Email'.padEnd(40) + 'Must Change Pwd');
  console.log('─'.repeat(90));
  rows.forEach(u => {
    console.log(
      u.role.padEnd(8) +
      (u.name || '').padEnd(25) +
      u.email.padEnd(40) +
      (u.must_change_password ? '⚠️  YES' : '✓ no')
    );
  });
  console.log(`\nTotal: ${rows.length} user(s)\n`);
}

async function resetPassword(email, newPassword) {
  // Validate password strength
  if (newPassword.length < 8) {
    console.error('❌ Password must be at least 8 characters');
    process.exit(1);
  }
  if (!/[A-Z]/.test(newPassword)) {
    console.error('❌ Password must contain at least one uppercase letter');
    process.exit(1);
  }
  if (!/[a-z]/.test(newPassword)) {
    console.error('❌ Password must contain at least one lowercase letter');
    process.exit(1);
  }
  if (!/\d/.test(newPassword)) {
    console.error('❌ Password must contain at least one number');
    process.exit(1);
  }

  const { rows: users } = await pool.query(
    'SELECT id, name, email, role FROM users WHERE email = $1',
    [email.toLowerCase()]
  );

  if (!users.length) {
    console.error(`❌ No user found with email: ${email}`);
    console.log('   Run with --list to see all users');
    process.exit(1);
  }

  const user = users[0];
  const hash = await bcrypt.hash(newPassword, 12);

  await pool.query(
    `UPDATE users SET password_hash = $1, must_change_password = false WHERE id = $2`,
    [hash, user.id]
  );

  console.log(`\n✅ Password reset successfully!`);
  console.log(`   User:  ${user.name} (${user.role})`);
  console.log(`   Email: ${user.email}`);
  console.log(`   New password: ${newPassword}`);
  console.log(`\n   ⚠️  Share the new password securely. The user can change it in the app.\n`);
}

async function forcePasswordChangeOnNextLogin(email) {
  const { rowCount } = await pool.query(
    `UPDATE users SET must_change_password = true WHERE email = $1`,
    [email.toLowerCase()]
  );
  if (rowCount === 0) {
    console.error(`❌ No user found with email: ${email}`);
    process.exit(1);
  }
  console.log(`\n✅ User ${email} will be forced to change password on next login.\n`);
}

async function main() {
  try {
    if (flags.list) {
      await listUsers();
    } else if (flags.email && flags.password) {
      await resetPassword(flags.email, flags.password);
    } else if (flags.email && flags['force-change']) {
      await forcePasswordChangeOnNextLogin(flags.email);
    } else {
      console.log(`
Peace Mindset — Password Reset Tool
────────────────────────────────────

Commands:
  Reset password immediately:
    node scripts/reset-password.js --email "user@email.com" --password "NewPass@2026!"

  Force change on next login:
    node scripts/reset-password.js --email "user@email.com" --force-change

  List all users:
    node scripts/reset-password.js --list

Password requirements:
  • At least 8 characters
  • At least one uppercase letter
  • At least one lowercase letter
  • At least one number

Examples:
  node scripts/reset-password.js --email "adminpeacemindset.edu.zm@gmail.com" --password "Admin@NewPass1"
  node scripts/reset-password.js --email "parent@example.com" --password "Parent@Pass2026"
  node scripts/reset-password.js --email "grace@example.com" --force-change
`);
    }
  } catch (err) {
    console.error('❌ Error:', err.message);
    if (err.message.includes('ECONNREFUSED') || err.message.includes('connect')) {
      console.error('   Could not connect to database. Check DATABASE_URL in .env');
    }
    process.exit(1);
  } finally {
    await pool.end();
  }
}

main();
