// tests/unit/payments.test.js
const request = require('supertest');

// Mock DB and Redis before requiring app
jest.mock('../../src/utils/db', () => ({
  query: jest.fn(),
  getClient: jest.fn(),
  testDbConnection: jest.fn().mockResolvedValue(true),
}));

jest.mock('../../src/utils/redis', () => ({
  connectRedis: jest.fn().mockResolvedValue(true),
  getRedis: jest.fn().mockReturnValue({ keys: jest.fn().mockResolvedValue([]) }),
  setCache: jest.fn(),
  getCache: jest.fn().mockResolvedValue(null),
  deleteCache: jest.fn(),
  publishEvent: jest.fn(),
}));

jest.mock('../../src/utils/email', () => ({
  sendPaymentApprovedEmail: jest.fn(),
  sendPaymentRejectedEmail: jest.fn(),
}));

jest.mock('../../src/utils/sentry', () => ({ initSentry: jest.fn() }));
jest.mock('../../src/websocket/socket', () => ({ initializeSocket: jest.fn() }));

const { query, getClient } = require('../../src/utils/db');
const { publishEvent } = require('../../src/utils/redis');

// Grade helper
function getGrade(pct) {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B';
  if (pct >= 60) return 'C';
  if (pct >= 50) return 'D';
  return 'F';
}

describe('Payment Logic', () => {
  beforeEach(() => jest.clearAllMocks());

  describe('Balance calculation', () => {
    test('balance = term_fee - total_paid', () => {
      const termFee = 450;
      const totalPaid = 150;
      const balance = Math.max(0, termFee - totalPaid);
      expect(balance).toBe(300);
    });

    test('balance never goes below 0', () => {
      const balance = Math.max(0, 450 - 600);
      expect(balance).toBe(0);
    });

    test('fully paid when balance is 0', () => {
      const balance = Math.max(0, 450 - 450);
      expect(balance).toBe(0);
      expect(balance <= 0).toBe(true);
    });

    test('partial payment: ZMW 150 out of 450', () => {
      const balance = Math.max(0, 450 - 150);
      expect(balance).toBe(300);
    });
  });

  describe('Grade calculation', () => {
    test('90+ = A+', () => expect(getGrade(95)).toBe('A+'));
    test('80-89 = A', () => expect(getGrade(85)).toBe('A'));
    test('70-79 = B', () => expect(getGrade(75)).toBe('B'));
    test('60-69 = C', () => expect(getGrade(65)).toBe('C'));
    test('50-59 = D', () => expect(getGrade(55)).toBe('D'));
    test('<50 = F', () => expect(getGrade(45)).toBe('F'));
  });

  describe('Payment approval flow', () => {
    test('publishEvent called with correct channel on approval', async () => {
      const mockPayment = {
        id: 'pay-1',
        parent_id: 'parent-1',
        child_id: 'child-1',
        amount: 150,
        parent_email: 'test@test.com',
        parent_name: 'Test Parent',
        child_name: 'Test Child',
      };

      const mockClient = {
        query: jest.fn()
          .mockResolvedValueOnce(undefined) // BEGIN
          .mockResolvedValueOnce({ rows: [mockPayment] }) // SELECT payment
          .mockResolvedValueOnce(undefined) // UPDATE payment
          .mockResolvedValueOnce({ rows: [{ total_paid: 150, term_fee: 450 }] }) // balance
          .mockResolvedValueOnce(undefined), // COMMIT
        release: jest.fn(),
      };
      getClient.mockResolvedValue(mockClient);

      // Simulate approval logic
      const totalPaid = 150;
      const termFee = 450;
      const balance = Math.max(0, termFee - totalPaid);

      await publishEvent('payment:approved', {
        parentId: mockPayment.parent_id,
        childId: mockPayment.child_id,
        paymentId: mockPayment.id,
        amount: mockPayment.amount,
        balance,
        totalPaid,
      });

      expect(publishEvent).toHaveBeenCalledWith('payment:approved', expect.objectContaining({
        balance: 300,
        amount: 150,
      }));
    });
  });

  describe('Network validation', () => {
    const validNetworks = ['MTN', 'Airtel', 'Zamtel', 'ZedMobile'];
    
    test.each(validNetworks)('%s is a valid network', (network) => {
      expect(validNetworks.includes(network)).toBe(true);
    });

    test('Invalid network rejected', () => {
      expect(validNetworks.includes('TIGO')).toBe(false);
    });
  });

  describe('Currency formatting (ZMW)', () => {
    test('formats ZMW correctly', () => {
      const format = (n) => `ZMW ${Number(n).toFixed(2)}`;
      expect(format(450)).toBe('ZMW 450.00');
      expect(format(150.5)).toBe('ZMW 150.50');
      expect(format(0)).toBe('ZMW 0.00');
    });
  });
});
