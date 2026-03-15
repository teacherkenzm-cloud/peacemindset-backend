require('dotenv').config({ path: '../.env' });
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { Pool } = require('pg');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

async function seed() {
  const client = await pool.connect();
  console.log('🌱 Starting seed...');

  try {
    await client.query('BEGIN');

    // ── Admin user ──────────────────────────────────────
    const adminEmail = 'adminpeacemindset.edu.zm@gmail.com';
    const adminPassHash = await bcrypt.hash('ChangeMe@2026!', 12);
    const adminId = uuidv4();

    await client.query(
      `INSERT INTO users (id, name, email, password_hash, role, must_change_password, email_verified)
       VALUES ($1, $2, $3, $4, 'admin', true, true)
       ON CONFLICT (email) DO UPDATE SET
         password_hash = EXCLUDED.password_hash,
         must_change_password = true`,
      [adminId, 'School Admin', adminEmail, adminPassHash]
    );
    console.log(`✅ Admin: ${adminEmail} / ChangeMe@2026!`);

    // ── Example parent ──────────────────────────────────
    const parentEmail = 'parent.example@gmail.com';
    const existing = await client.query('SELECT id FROM users WHERE email = $1', [parentEmail]);
    if (existing.rows.length) {
      console.log('ℹ️  Example parent already exists, skipping.');
      await client.query('COMMIT');
      return;
    }

    const parentPassHash = await bcrypt.hash('Parent@2026!', 12);
    const parentId = uuidv4();

    await client.query(
      `INSERT INTO users (id, name, email, phone, password_hash, role, must_change_password, email_verified)
       VALUES ($1, $2, $3, $4, $5, 'parent', false, true)`,
      [parentId, 'Grace Mwape', parentEmail, '0971234567', parentPassHash]
    );
    console.log(`✅ Parent: ${parentEmail} / Parent@2026!`);

    // ── Child ────────────────────────────────────────────
    const childId = uuidv4();
    await client.query(
      `INSERT INTO children (id, parent_id, name, class, admission_no, date_of_birth)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [childId, parentId, 'Chisomo Mwape', 'Grade 3', 'PMPS-2024-001', '2016-03-15']
    );
    console.log(`✅ Child: Chisomo Mwape (Grade 3)`);

    // ── Sample approved payment ──────────────────────────
    const payId = uuidv4();
    await client.query(
      `INSERT INTO payments (id, parent_id, child_id, amount, network, transaction_id, status, approved_by, approved_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'approved', $7, NOW())`,
      [payId, parentId, childId, 150.00, 'MTN', 'MTN-TXN-SEED-001', adminId]
    );
    console.log(`✅ Sample payment: ZMW 150 (approved)`);

    // ── Sample pending payment ───────────────────────────
    await client.query(
      `INSERT INTO payments (id, parent_id, child_id, amount, network, transaction_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
      [uuidv4(), parentId, childId, 150.00, 'Airtel', 'AIR-TXN-SEED-002']
    );
    console.log(`✅ Sample payment: ZMW 150 (pending)`);

    // ── Sample results ────────────────────────────────────
    const subjects = [
      { subject: 'Mathematics', score: 85, max: 100 },
      { subject: 'English', score: 78, max: 100 },
      { subject: 'Science', score: 92, max: 100 },
      { subject: 'Social Studies', score: 70, max: 100 },
      { subject: 'Religious Education', score: 88, max: 100 },
    ];

    for (const s of subjects) {
      await client.query(
        `INSERT INTO results (child_id, term, academic_year, subject, score, max_score, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (child_id, term, subject, academic_year) DO NOTHING`,
        [childId, '1', '2025/2026', s.subject, s.score, s.max, adminId]
      );
    }
    console.log(`✅ Sample results: ${subjects.length} subjects for Term 1`);

    // ── Sample announcement ───────────────────────────────
    await client.query(
      `INSERT INTO announcements (title, body, created_by)
       VALUES ($1, $2, $3)`,
      [
        'Welcome Back to Term 1 - 2025/2026',
        'Dear Parents,\n\nWelcome back to the new academic term! School fees for Term 1 are ZMW 450 per child. Please ensure payment is submitted via mobile money and uploaded on the parent portal.\n\nFor queries, contact us at the school office.\n\nThank you,\nPeace Mindset School Administration',
        adminId,
      ]
    );
    console.log(`✅ Sample announcement created`);

    await client.query('COMMIT');
    console.log('\n🎉 Seed completed successfully!');
    console.log('\n📋 Login Credentials:');
    console.log(`   Admin:  ${adminEmail} / ChangeMe@2026!  (must change password on first login)`);
    console.log(`   Parent: ${parentEmail} / Parent@2026!`);

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Seed failed:', err);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();
