import nodemailer, { type SentMessageInfo, type Transporter } from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Transport des mails : SMTP en production, mémoire en test. */
export interface Mailer {
  send(message: MailMessage): Promise<unknown>;
  close(): void;
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** tls : TLS dès la connexion (465) ; starttls : passage en TLS obligatoire (587). */
  secure: 'tls' | 'starttls';
  user: string | undefined;
  password: string | undefined;
  from: string;
}

export class SmtpMailer implements Mailer {
  readonly #transport: Transporter;
  readonly #from: string;

  /** `transport` : transport déjà construit, pour les tests (flux en mémoire). */
  constructor(config: SmtpConfig, transport?: Transporter) {
    this.#from = config.from;
    // Toujours chiffré : TLS dès la connexion (secure), sinon passage en TLS obligatoire
    // (requireTLS, STARTTLS) avant tout envoi. Jamais d'envoi en clair.
    this.#transport =
      transport ??
      nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure === 'tls',
        requireTLS: true,
        connectionTimeout: 5000,
        greetingTimeout: 5000,
        socketTimeout: 15_000,
        ...(config.user ? { auth: { user: config.user, pass: config.password ?? '' } } : {}),
      });
  }

  async send(message: MailMessage): Promise<SentMessageInfo> {
    return this.#transport.sendMail({ from: this.#from, ...message });
  }

  close(): void {
    this.#transport.close();
  }
}

/** Transport factice : garde les mails en mémoire (tests). */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  async send(message: MailMessage): Promise<void> {
    this.sent.push(message);
  }
  close(): void {}
}
