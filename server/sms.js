import dotenv from 'dotenv';
dotenv.config(); // подхватываем .env именно в этом модуле


// sms.js — реальная отправка через Twilio
import twilio from 'twilio';

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken  = process.env.TWILIO_AUTH_TOKEN;
const fromNumber = process.env.TWILIO_FROM_NUMBER;

if (!accountSid || !authToken || !fromNumber) {
  console.warn('[sms] Twilio env variables are not set. SMS sending will not work.');
}

const client = twilio(accountSid, authToken);

export async function sendSms(to, text) {
  try {
    if (!to) {
      console.warn('[sms] No phone number provided, skipping SMS.');
      return;
    }

    if (!accountSid || !authToken || !fromNumber) {
      console.warn('[sms] Twilio config missing, cannot send SMS.');
      return;
    }

    const message = await client.messages.create({
      body: text,
      from: fromNumber,
      to: to
    });

    console.log('[sms] SMS sent:', {
      sid: message.sid,
      to: message.to
    });
  } catch (err) {
    console.error('[sms] send error:', err);
  }
}
