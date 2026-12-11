import nodemailer from "nodemailer";

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/**
 * SMTP when SMTP_URL is set (e.g. smtps://user:pass@smtp.example.com:465),
 * otherwise emails are printed to the server log so development works
 * without an email account.
 *
 * Emailed links are bearer credentials, so in production the logged body is
 * redacted by default (set REDACT_EMAIL_LOGS=0 to bring the old behavior
 * back). Configure SMTP_URL for real deployments; without it nobody can
 * receive director/coach links except via the director-link CLI.
 */
export function createMailer(log: (msg: string) => void = console.log): Mailer {
  const url = process.env.SMTP_URL;
  const from = process.env.MAIL_FROM ?? "OpenMat <no-reply@openmat.local>";
  if (!url) {
    // Redacted by default in production; REDACT_EMAIL_LOGS=0 opts back in.
    const redact = process.env.REDACT_EMAIL_LOGS !== "0" && process.env.NODE_ENV === "production";
    return {
      async send(mail) {
        if (redact) {
          log(`--- email (not sent: SMTP_URL isn't set; body redacted — configure SMTP_URL so links can be delivered) ---\nTo: ${mail.to}\nSubject: ${mail.subject}\n---`);
        } else {
          log(`\n--- email (not sent: SMTP_URL isn't set) ---\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n---\n`);
        }
      },
    };
  }
  const transport = nodemailer.createTransport(url);
  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail });
    },
  };
}

/** Collects emails instead of sending them (tests). */
export function memoryMailer(): Mailer & { sent: Mail[] } {
  const sent: Mail[] = [];
  return {
    sent,
    async send(mail) {
      sent.push(mail);
    },
  };
}
