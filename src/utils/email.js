const nodemailer = require('nodemailer');
const logger = require('./logger');

let transporter;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter;
}

async function sendEmail({ to, subject, html, text }) {
  try {
    const info = await getTransporter().sendMail({
      from: `"Peace Mindset School" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
      to,
      subject,
      html,
      text,
    });
    logger.info(`Email sent to ${to}: ${info.messageId}`);
    return info;
  } catch (err) {
    logger.error('Email send error:', err);
    // Don't throw - email failures shouldn't break main flow
  }
}

async function sendPaymentApprovedEmail({ parentEmail, parentName, childName, amount, balance }) {
  const html = `
    <div style="font-family: 'Poppins', Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8f9fa; padding: 20px; border-radius: 12px;">
      <div style="background: linear-gradient(135deg, #1B5E20, #4CAF50); padding: 30px; border-radius: 8px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 24px;">✅ Payment Approved</h1>
        <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0;">Peace Mindset Private School</p>
      </div>
      <div style="background: white; padding: 30px; border-radius: 8px; margin-top: 16px;">
        <p style="font-size: 16px; color: #333;">Dear <strong>${parentName}</strong>,</p>
        <p style="color: #555;">Your payment of <strong style="color: #1B5E20;">ZMW ${Number(amount).toFixed(2)}</strong> for <strong>${childName}</strong> has been approved.</p>
        <div style="background: #f0f7f0; padding: 20px; border-radius: 8px; border-left: 4px solid #4CAF50; margin: 20px 0;">
          <p style="margin: 0; font-size: 14px; color: #666;">Remaining Balance</p>
          <p style="margin: 4px 0 0; font-size: 28px; font-weight: 700; color: ${balance <= 0 ? '#4CAF50' : '#FF6B00'};">ZMW ${Number(balance).toFixed(2)}</p>
          ${balance <= 0 ? '<p style="margin: 4px 0 0; color: #4CAF50; font-size: 14px;">🎉 Fully paid!</p>' : ''}
        </div>
        <p style="color: #555; font-size: 14px;">Log in to your parent portal to view your payment history and download receipts.</p>
        <a href="${process.env.FRONTEND_URL}/dashboard" style="display: inline-block; background: linear-gradient(135deg, #1B5E20, #4CAF50); color: white; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; margin-top: 10px;">View Dashboard</a>
      </div>
      <p style="text-align: center; color: #999; font-size: 12px; margin-top: 16px;">Peace Mindset Private School • Mokambo, Mufulira • Opposite New Immigration Camp</p>
    </div>`;

  await sendEmail({ to: parentEmail, subject: '✅ Payment Approved - Peace Mindset School', html });
}

async function sendPaymentRejectedEmail({ parentEmail, parentName, childName, amount, reason }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #f8f9fa; padding: 20px; border-radius: 12px;">
      <div style="background: linear-gradient(135deg, #B71C1C, #EF5350); padding: 30px; border-radius: 8px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 24px;">❌ Payment Rejected</h1>
        <p style="color: rgba(255,255,255,0.9); margin: 8px 0 0;">Peace Mindset Private School</p>
      </div>
      <div style="background: white; padding: 30px; border-radius: 8px; margin-top: 16px;">
        <p>Dear <strong>${parentName}</strong>,</p>
        <p>Your payment of <strong>ZMW ${Number(amount).toFixed(2)}</strong> for <strong>${childName}</strong> was rejected.</p>
        <div style="background: #fff3f3; padding: 16px; border-radius: 8px; border-left: 4px solid #EF5350; margin: 16px 0;">
          <p style="margin: 0; font-weight: 600; color: #B71C1C;">Reason:</p>
          <p style="margin: 4px 0 0; color: #555;">${reason || 'Please contact the school office for details.'}</p>
        </div>
        <p>Please resubmit with correct payment proof or contact us for assistance.</p>
        <a href="${process.env.FRONTEND_URL}/dashboard" style="display: inline-block; background: #1B5E20; color: white; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; margin-top: 10px;">Resubmit Payment</a>
      </div>
    </div>`;

  await sendEmail({ to: parentEmail, subject: '❌ Payment Update - Peace Mindset School', html });
}

async function sendAnnouncementEmail({ to, title, body }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f8f9fa; border-radius: 12px;">
      <div style="background: linear-gradient(135deg, #1B5E20, #4CAF50); padding: 30px; border-radius: 8px; text-align: center;">
        <h1 style="color: white; margin: 0; font-size: 22px;">📢 ${title}</h1>
        <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0;">Peace Mindset Private School</p>
      </div>
      <div style="background: white; padding: 30px; border-radius: 8px; margin-top: 16px;">
        <p style="color: #333; line-height: 1.6;">${body.replace(/\n/g, '<br>')}</p>
        <a href="${process.env.FRONTEND_URL}/dashboard" style="display: inline-block; background: #1B5E20; color: white; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; margin-top: 16px;">View Dashboard</a>
      </div>
    </div>`;

  await sendEmail({ to, subject: `📢 ${title} - Peace Mindset School`, html });
}

async function sendWelcomeEmail({ to, name, tempPassword }) {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background: #f8f9fa; border-radius: 12px;">
      <div style="background: linear-gradient(135deg, #1B5E20, #4CAF50); padding: 30px; border-radius: 8px; text-align: center;">
        <h1 style="color: white; margin: 0;">🎓 Welcome to Peace Mindset!</h1>
      </div>
      <div style="background: white; padding: 30px; border-radius: 8px; margin-top: 16px;">
        <p>Dear <strong>${name}</strong>,</p>
        <p>Welcome to the Peace Mindset Private School Parent Portal! Your account has been created.</p>
        ${tempPassword ? `<div style="background: #f0f7f0; padding: 16px; border-radius: 8px; border-left: 4px solid #4CAF50; margin: 16px 0;">
          <p style="margin: 0;"><strong>Temporary Password:</strong> <code style="background: #e8f5e9; padding: 2px 6px; border-radius: 4px;">${tempPassword}</code></p>
          <p style="margin: 8px 0 0; color: #666; font-size: 13px;">Please change your password after first login.</p>
        </div>` : ''}
        <a href="${process.env.FRONTEND_URL}/login" style="display: inline-block; background: #1B5E20; color: white; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; margin-top: 10px;">Login Now</a>
      </div>
    </div>`;

  await sendEmail({ to, subject: '🎓 Welcome to Peace Mindset Private School', html });
}

module.exports = {
  sendEmail,
  sendPaymentApprovedEmail,
  sendPaymentRejectedEmail,
  sendAnnouncementEmail,
  sendWelcomeEmail,
};
