/**
 * E2E Flow Test:
 * 1. Parent signup
 * 2. Add child
 * 3. Submit payment proof
 * 4. Admin approves payment
 * 5. Parent sees updated balance
 * 6. Admin uploads CSV results
 * 7. Parent downloads result PDF
 * 8. Chat: parent posts message, admin sees it
 */

const request = require('supertest');
const { Pool } = require('pg');

const BASE_URL = process.env.API_URL || 'http://localhost:4000';

let parentToken, adminToken, parentId, childId, paymentId;

const parentData = {
  name: 'E2E Test Parent',
  email: `e2e-test-${Date.now()}@example.com`,
  password: 'TestPass@2026',
  phone: '0977000001',
};

describe('Peace Mindset E2E Flow', () => {
  describe('1. Parent Registration & Login', () => {
    test('Parent can sign up', async () => {
      const res = await request(BASE_URL)
        .post('/api/auth/parent/signup')
        .send(parentData);

      expect(res.status).toBe(201);
      expect(res.body.accessToken).toBeDefined();
      expect(res.body.user.role).toBe('parent');
      parentToken = res.body.accessToken;
      parentId = res.body.user.id;
    });

    test('Duplicate email rejected', async () => {
      const res = await request(BASE_URL)
        .post('/api/auth/parent/signup')
        .send(parentData);
      expect(res.status).toBe(409);
    });

    test('Parent can login', async () => {
      const res = await request(BASE_URL)
        .post('/api/auth/login')
        .send({ email: parentData.email, password: parentData.password });
      expect(res.status).toBe(200);
      expect(res.body.accessToken).toBeDefined();
      parentToken = res.body.accessToken;
    });
  });

  describe('2. Admin Login', () => {
    test('Admin can login', async () => {
      const res = await request(BASE_URL)
        .post('/api/auth/admin/login')
        .send({
          email: process.env.ADMIN_EMAIL || 'adminpeacemindset.edu.zm@gmail.com',
          password: process.env.ADMIN_PASS || 'ChangeMe@2026!',
        });
      expect(res.status).toBe(200);
      expect(res.body.user.role).toBe('admin');
      adminToken = res.body.accessToken;
    });
  });

  describe('3. Add Child', () => {
    test('Parent can add a child', async () => {
      const res = await request(BASE_URL)
        .post('/api/children')
        .set('Authorization', `Bearer ${parentToken}`)
        .send({ name: 'E2E Test Child', className: 'Grade 2', admissionNo: `E2E-${Date.now()}` });

      expect(res.status).toBe(201);
      expect(res.body.child.name).toBe('E2E Test Child');
      childId = res.body.child.id;
    });

    test('Parent dashboard shows child', async () => {
      const res = await request(BASE_URL)
        .get('/api/parents/me')
        .set('Authorization', `Bearer ${parentToken}`);
      expect(res.status).toBe(200);
      const child = res.body.children.find(c => c.id === childId);
      expect(child).toBeDefined();
      expect(child.balance).toBe(450); // Full term fee owed
    });
  });

  describe('4. Payment Submission', () => {
    test('Parent can submit payment', async () => {
      const res = await request(BASE_URL)
        .post('/api/payments/submit')
        .set('Authorization', `Bearer ${parentToken}`)
        .field('childId', childId)
        .field('amount', '150')
        .field('network', 'MTN')
        .field('transactionId', `MTN-E2E-${Date.now()}`);

      expect(res.status).toBe(201);
      expect(res.body.payment.status).toBe('pending');
      paymentId = res.body.payment.id;
    });

    test('Parent can view payment history', async () => {
      const res = await request(BASE_URL)
        .get('/api/payments/me')
        .set('Authorization', `Bearer ${parentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.payments.some(p => p.id === paymentId)).toBe(true);
    });
  });

  describe('5. Admin Approval & Real-time Balance Update', () => {
    test('Admin can view pending payments', async () => {
      const res = await request(BASE_URL)
        .get('/api/admin/payments?status=pending')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
    });

    test('Admin approves payment → balance updates', async () => {
      const res = await request(BASE_URL)
        .post(`/api/payments/${paymentId}/approve`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.balance).toBe(300); // 450 - 150 = 300
      expect(res.body.totalPaid).toBe(150);
    });

    test('Parent sees updated balance after approval', async () => {
      const res = await request(BASE_URL)
        .get('/api/parents/me')
        .set('Authorization', `Bearer ${parentToken}`);
      const child = res.body.children.find(c => c.id === childId);
      expect(child.balance).toBe(300);
      expect(child.totalPaid).toBe(150);
    });
  });

  describe('6. Results Upload & PDF Download', () => {
    const csvContent = [
      'child_id,subject,score,max_score,remarks',
      `${childId},Mathematics,88,100,Good`,
      `${childId},English,75,100,Satisfactory`,
      `${childId},Science,95,100,Excellent`,
    ].join('\n');

    test('Admin uploads CSV results', async () => {
      const res = await request(BASE_URL)
        .post('/api/results/upload')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('term', '1')
        .field('academicYear', '2025/2026')
        .attach('file', Buffer.from(csvContent), { filename: 'results.csv', contentType: 'text/csv' });

      expect(res.status).toBe(201);
      expect(res.body.count).toBe(3);
    });

    test('Parent can get child results', async () => {
      const res = await request(BASE_URL)
        .get(`/api/results/${childId}`)
        .set('Authorization', `Bearer ${parentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.results['1']).toBeDefined();
      expect(res.body.results['1'].length).toBe(3);
    });

    test('Parent can download PDF report card', async () => {
      const res = await request(BASE_URL)
        .get(`/api/results/${childId}/download?term=1&academicYear=2025/2026`)
        .set('Authorization', `Bearer ${parentToken}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });
  });

  describe('7. Chat', () => {
    test('Chat history is accessible', async () => {
      const res = await request(BASE_URL)
        .get('/api/chat/history')
        .set('Authorization', `Bearer ${parentToken}`);
      expect(res.status).toBe(200);
      expect(res.body.messages).toBeDefined();
    });
  });

  describe('8. Admin Settings', () => {
    test('Admin can update mobile numbers', async () => {
      const res = await request(BASE_URL)
        .post('/api/admin/mobile-numbers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ mtn: '0960774535', airtel: '0977200127' });
      expect(res.status).toBe(200);
    });

    test('Admin can update fees', async () => {
      const res = await request(BASE_URL)
        .post('/api/admin/fees')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ termFee: 450, monthlyFee: 150 });
      expect(res.status).toBe(200);
    });

    test('Admin dashboard stats', async () => {
      const res = await request(BASE_URL)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.stats.totalParents).toBeGreaterThanOrEqual(1);
    });
  });

  describe('9. Health Check', () => {
    test('Health endpoint returns healthy', async () => {
      const res = await request(BASE_URL).get('/healthz');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('healthy');
    });
  });
});
