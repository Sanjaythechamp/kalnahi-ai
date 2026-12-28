import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Brand } from './ui';

export type SignInStep = 'email' | 'code' | 'name' | 'pending' | 'disabled';
type Props = {
  step: SignInStep;
  email: string;
  busy: boolean;
  error: string;
  // News that is not a problem, shown on the waiting step.
  notice: string;
  onEmail(email: string): void;
  onCode(token: string): void;
  // 'unreached' means the request never got to the server.
  onResend(): Promise<'sent' | 'refused' | 'unreached'>;
  onName(name: string, phone: string): void;
  // From the code step this goes back to the email; from the waiting step it checks the account again.
  onRestart(): void;
  onSignOut(): void;
};

const rows = ['Enter your email', 'Enter the code', 'Tell us your name'];
const rowOf = { email: 0, code: 1, name: 2, pending: 2, disabled: -1 };
// The same wait as `throttleCode` on the server.
const resendAfter = 60;

export function SignIn(props: Props) {
  const { step } = props;
  const row = rowOf[step];
  const Step = { email: EmailStep, code: CodeStep, name: NameStep, pending: PendingStep, disabled: DisabledStep }[step];
  return (
    <main className="signin">
      <section className="signin-panel" aria-label="kalNahi">
        <div className="glow" />
        <Brand />
        {row >= 0 && (
          <p className="signin-count">
            Step {row + 1} of {rows.length}
          </p>
        )}
        <div className="signin-intro">
          <p className="signin-headline">
            Kal nahi. <br />
            Aaj.
          </p>
          {row >= 0 && (
            <>
              <p>Three steps to start.</p>
              <ol>
                {rows.map((text, i) => (
                  <li key={text} aria-current={i === row ? 'step' : undefined}>
                    {text}
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
      </section>
      <div className="signin-side">
        <Step key={step} {...props} />
        <a className="link signin-guide" href="/guide">
          New here? See how kalNahi works
        </a>
      </div>
    </main>
  );
}

function Problem({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="error">
      {text}
    </p>
  ) : null;
}

// `aria-disabled` rather than `disabled`, so the button keeps the keyboard focus while a request runs.
function Submit({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <button className="primary" aria-disabled={busy}>
      {children}
    </button>
  );
}

function submitting(busy: boolean, send: (fields: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!busy) send(new FormData(e.currentTarget));
  };
}
const valueOf = (fields: FormData, name: string) => String(fields.get(name) ?? '').trim();

function EmailStep({ email, busy, error, onEmail }: Props) {
  return (
    <form className="stack" onSubmit={submitting(busy, (f) => onEmail(valueOf(f, 'email')))}>
      <h1>Create your account or sign in</h1>
      <p className="muted" id="signin-line">
        We'll email you a 6-digit code. No password.
      </p>
      <label className="field">
        Email
        <input
          type="email"
          name="email"
          required
          autoFocus
          maxLength={254}
          autoComplete="email"
          placeholder="you@example.com"
          defaultValue={email}
          aria-describedby="signin-line"
        />
      </label>
      <Problem text={error} />
      <Submit busy={busy}>Send code</Submit>
    </form>
  );
}

const digits = (text: string) => text.replace(/\D/g, '').slice(0, 6);

function CodeStep({ email, busy, error, onCode, onResend, onRestart }: Props) {
  const [token, setToken] = useState('');
  const [sends, count] = useState(0);
  const [left, setLeft] = useState(resendAfter);
  const input = useRef<HTMLInputElement>(null);
  async function resend() {
    // The button is about to be disabled, so focus moves to the field.
    input.current?.focus();
    const outcome = await onResend();
    // Only a new code replaces the old one.
    if (outcome === 'sent') setToken('');
    if (outcome === 'unreached') return;
    // The wait starts again after any answer. The server counts only the sends it accepted, so after a
    // refusal this can be longer than needed.
    setLeft(resendAfter);
    count((n) => n + 1);
  }
  useEffect(() => {
    const end = Date.now() + resendAfter * 1000;
    const timer = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setLeft(seconds);
      if (!seconds) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [sends]);
  return (
    <form className="stack" onSubmit={submitting(busy, () => onCode(token))}>
      <h1 id="signin-title">Enter the code</h1>
      <p className="muted" id="signin-line">
        Sent to {email}.
      </p>
      <div className="field">
        <input
          ref={input}
          className="signin-code"
          name="token"
          required
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          title="6 digits"
          aria-labelledby="signin-title"
          aria-describedby="signin-line"
          value={token}
          onChange={(e) => setToken(digits(e.target.value))}
          onPaste={(e) => {
            // maxLength would cut "123 456" short before the space is removed.
            e.preventDefault();
            const pasted = digits(e.clipboardData.getData('text'));
            if (pasted) setToken(pasted);
          }}
        />
      </div>
      <Problem text={error} />
      <Submit busy={busy}>Verify</Submit>
      <div className="signin-links">
        <button
          type="button"
          className="link"
          disabled={busy || left > 0}
          onClick={() => void resend()}
        >
          {left > 0 ? `Send a new code in ${left}s` : 'Send a new code'}
        </button>
        <button type="button" className="link" disabled={busy} onClick={onRestart}>
          Use another email
        </button>
      </div>
    </form>
  );
}

function NameStep({ busy, error, onName, onSignOut }: Props) {
  return (
    <form
      className="stack"
      onSubmit={submitting(busy, (f) => onName(valueOf(f, 'name'), valueOf(f, 'phone')))}
    >
      <h1>What should we call you?</h1>
      <label className="field">
        Name
        <input name="name" required autoFocus maxLength={60} pattern=".*\S.*" autoComplete="name" />
      </label>
      <label className="field">
        Phone number (optional)
        <input
          type="tel"
          name="phone"
          maxLength={20}
          pattern="[0-9 +\-]{7,20}"
          title="7 to 20 digits. Spaces, + and - are fine."
          autoComplete="tel"
        />
      </label>
      <Problem text={error} />
      <Submit busy={busy}>Finish</Submit>
      <div className="signin-links">
        <button type="button" className="link" disabled={busy} onClick={onSignOut}>
          Use another email
        </button>
      </div>
    </form>
  );
}

// The last two steps have no field, so their heading takes the focus and is read out.
function Heading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}

function PendingStep({ email, busy, error, notice, onRestart, onSignOut }: Props) {
  return (
    <div className="stack">
      <Heading>Waiting for approval</Heading>
      <div>
        <p className="muted">
          Your account for {email} is with the kalNahi team. You'll be able to use the app as soon as it's approved.
        </p>
        {/* Always present, so that a screen reader announces the text when it appears. */}
        <p role="status">{notice}</p>
      </div>
      <Problem text={error} />
      <div className="actions">
        <button className="primary" aria-disabled={busy} onClick={() => !busy && onRestart()}>
          Check again
        </button>
        <button className="secondary" aria-disabled={busy} onClick={() => !busy && onSignOut()}>
          Sign out
        </button>
      </div>
    </div>
  );
}

function DisabledStep({ busy, error, onSignOut }: Props) {
  return (
    <div className="stack">
      <Heading>This account has been turned off.</Heading>
      <p className="muted">Contact the person who gave you kalNahi.</p>
      <Problem text={error} />
      <div className="actions">
        <button className="primary" aria-disabled={busy} onClick={() => !busy && onSignOut()}>
          Sign out
        </button>
      </div>
    </div>
  );
}
