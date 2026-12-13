// Types minimaux de nodemailer (le paquet n'en fournit pas) : seulement ce que Kalende utilise.
declare module 'nodemailer' {
  export interface SendMailOptions {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }
  export interface SentMessageInfo {
    messageId: string;
    message?: Buffer | string;
  }
  export interface Transporter {
    sendMail(options: SendMailOptions): Promise<SentMessageInfo>;
    close(): void;
  }
  export function createTransport(options: Record<string, unknown>): Transporter;
  const nodemailer: { createTransport: typeof createTransport };
  export default nodemailer;
}
