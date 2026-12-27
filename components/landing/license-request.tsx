import { useState, useRef, useEffect, type SyntheticEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FilePlus2,
  KeyRound,
  LoaderCircle,
  Mail,
  MessageCircle,
  RefreshCw,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  MASTER_SUITE_SUPPORT_MAILTO,
  MASTER_SUITE_SUPPORT_EMAIL,
  MASTER_SUITE_SUPPORT_TEL,
  MASTER_SUITE_WHATSAPP_NUMBER,
} from '@/lib/site-config';
import {
  EMPTY_DETAILS,
  FIELD_LABELS,
  FIELD_LIMITS,
  POSITIONS,
  REQUEST_TYPES,
  normalizeField,
  readActivationDetails,
  requestLines,
  validateLicenseDetails,
} from '@/lib/license-request-validation';

type Details = typeof EMPTY_DETAILS;
type Field = keyof Details;
type Errors = Partial<Record<Field, string>>;
type Receipt = {
  recorded: true;
  reference: string;
  duplicate: boolean;
  supportNotified: boolean;
  confirmationEmail: 'accepted' | 'pending' | 'needs_review';
  canRetryNotifications: boolean;
  retryAfterSeconds: number;
};
const focusStyle =
  'outline-none focus-visible:ring-3 focus-visible:ring-[#1688E8]/45 focus-visible:ring-offset-2';
const inputStyle =
  'min-h-11 w-full min-w-0 rounded-lg border border-[#A9BED4] bg-white px-3 py-2.5 text-base font-normal text-[#062B55] placeholder:text-[#64748B] focus:border-[#087DE2] focus:outline-none focus:ring-2 focus:ring-[#1688E8]/25 disabled:bg-[#F3F7FA] aria-invalid:border-[#B42318] aria-invalid:focus:ring-[#B42318]/20';
const typeIcons = [FilePlus2, RefreshCw, ArrowRightLeft];
const placeholders: Partial<Record<Field, string>> = {
  fullName: 'Your full name',
  schoolName: 'Your school’s registered name',
  schoolId: 'e.g. MS-ABC-A7B2C',
  machineId: 'e.g. MS-AB12-CD34-EF56-7890',
  email: 'name@school.edu.gh',
  phone: 'e.g. 020 949 2966 or +44 20 7946 0958',
  location: 'Town / city, region and country',
};

// Shown whenever we were not emailed, with everything already written out.
function OtherWays({ details, title }: { details: Details; title: string }) {
  const text = [title, '', ...requestLines(details)].join('\n');
  const style = cn(
    'inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#A9BED4] bg-white px-4 text-sm font-bold text-[#062B55] hover:bg-[#EFF8FF]',
    focusStyle,
  );
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <a
        className={style}
        target="_blank"
        rel="noopener noreferrer"
        href={`https://wa.me/${MASTER_SUITE_WHATSAPP_NUMBER.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`}
      >
        <MessageCircle aria-hidden="true" className="size-4" />
        Send on WhatsApp
      </a>
      <a
        className={style}
        href={`${MASTER_SUITE_SUPPORT_MAILTO}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`}
      >
        <Mail aria-hidden="true" className="size-4" />
        Send by email
      </a>
    </div>
  );
}

export function LicenseButton({
  className,
  onOpen,
}: {
  className?: string;
  onOpen?: () => void;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => {
        onOpen?.();
        // Let a closing mobile sheet release its focus before opening a modal.
        requestAnimationFrame(() =>
          window.dispatchEvent(new Event('mastersuite:license')),
        );
      }}
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#087DE2] bg-[#087DE2] px-4 py-2.5 text-sm font-bold text-white shadow-[0_5px_14px_rgb(8_125_226/18%)] transition-colors hover:border-[#065DAA] hover:bg-[#065DAA] active:bg-[#062B55]',
        focusStyle,
        className,
      )}
    >
      <KeyRound aria-hidden="true" className="size-4 shrink-0" />
      Request Licence
    </button>
  );
}

export function LicenseRequest() {
  const dialog = useRef<HTMLDialogElement>(null);
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const busyRef = useRef(false);
  const completed = useRef(false);
  const submitted = useRef<Details | null>(null);
  const [details, setDetails] = useState<Details>({ ...EMPTY_DETAILS });
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState<Errors>({});
  const [message, setMessage] = useState('');
  const [notSent, setNotSent] = useState(false);
  const [pasted, setPasted] = useState('');
  const [pasteNote, setPasteNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [retryReady, setRetryReady] = useState(true);

  useEffect(() => {
    const open = () => {
      if (!dialog.current || dialog.current.open || busyRef.current) return;
      returnFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      if (completed.current) {
        setDetails({ ...EMPTY_DETAILS });
        submitted.current = null;
        setPasted('');
        setPasteNote('');
      }
      completed.current = false;
      setReceipt(null);
      setCopyStatus('');
      setErrors({});
      setMessage('');
      setNotSent(false);
      setStep(1);
      dialog.current.showModal();
      requestAnimationFrame(() => stageHeading.current?.focus());
    };
    window.addEventListener('mastersuite:license', open);
    return () => window.removeEventListener('mastersuite:license', open);
  }, []);

  useEffect(() => {
    if (dialog.current?.open) stageHeading.current?.focus();
  }, [step]);

  useEffect(() => {
    const delay = retryAt - Date.now();
    if (delay <= 0) return;
    const timer = setTimeout(() => setRetryReady(true), delay + 100);
    return () => clearTimeout(timer);
  }, [retryAt]);

  function close() {
    if (busyRef.current) return;
    dialog.current?.close();
  }

  function update(field: Field, value: string) {
    setDetails((previous) => ({ ...previous, [field]: value }));
    setErrors((previous) => ({ ...previous, [field]: undefined }));
  }

  function paste(text: string) {
    setPasted(text);
    if (!text.trim()) return setPasteNote('');
    const found = readActivationDetails(text);
    if (!found.machineId)
      return setPasteNote(
        'No Machine ID was found in this text. Copy it again from MasterSuite, or type the details below.',
      );
    const filled = Object.fromEntries(
      Object.entries(found).filter(([, value]) => value),
    );
    setDetails((previous) => ({ ...previous, ...filled }));
    setErrors((previous) => {
      const next = { ...previous };
      for (const name of Object.keys(filled) as Field[]) delete next[name];
      return next;
    });
    setPasteNote(
      found.schoolId
        ? 'Your details are filled in below. Please check them.'
        : 'The School ID is missing. In MasterSuite click Set Missing School ID, then copy again.',
    );
  }

  function validateOnBlur(field: Field) {
    const value = normalizeField(field, details[field]);
    const next = { ...details, [field]: value };
    setDetails(next);
    const result = validateLicenseDetails(next);
    setErrors((previous) => ({ ...previous, [field]: result.errors[field] }));
  }

  function showFeedback() {
    requestAnimationFrame(() => feedback.current?.focus());
  }

  async function send(payload: Details, retryNotifications = false) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMessage('');
    setNotSent(false);
    try {
      const response = await fetch('/api/license-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, retryNotifications }),
        signal: AbortSignal.timeout(30_000),
      });
      const result = await response.json();
      if (!response.ok) {
        if (
          !retryNotifications &&
          result.errors &&
          typeof result.errors === 'object'
        ) {
          const safeErrors: Errors = {};
          for (const field of Object.keys(EMPTY_DETAILS) as Field[])
            if (typeof result.errors[field] === 'string')
              safeErrors[field] = result.errors[field].slice(0, 300);
          setErrors(safeErrors);
        } else setNotSent(true);
        throw new Error(
          typeof result.message === 'string'
            ? result.message
            : 'Your request could not be confirmed. Please try again.',
        );
      }
      if (
        result.recorded !== true ||
        !/^MS-[A-F0-9]{20}$/.test(result.reference ?? '') ||
        typeof result.supportNotified !== 'boolean'
      ) {
        setNotSent(true);
        throw new Error('We could not confirm that your request was saved.');
      }
      setReceipt(result as Receipt);
      completed.current = true;
      const retryDelay =
        Math.max(0, Number(result.retryAfterSeconds) || 0) * 1000;
      setRetryReady(retryDelay <= 0);
      setRetryAt(Date.now() + retryDelay);
      setStep(3);
      requestAnimationFrame(() => stageHeading.current?.focus());
    } catch (error) {
      if (
        !retryNotifications &&
        !(error instanceof Error && error.constructor === Error)
      )
        setNotSent(true);
      setMessage(
        retryNotifications
          ? 'Your request remains saved. We could not confirm the email retry. Please try later or contact support with your reference.'
          : error instanceof Error &&
              error.constructor === Error
            ? error.message
            : 'The connection was interrupted.',
      );
      showFeedback();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    const result = validateLicenseDetails(details);
    setDetails(result.details);
    setErrors(result.errors);
    setNotSent(false);
    if (!result.valid) {
      setMessage('Please check the highlighted fields before submitting.');
      showFeedback();
      return;
    }
    submitted.current = result.details;
    void send(result.details);
  }

  async function copyReference() {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.reference);
      setCopyStatus('Reference copied.');
    } catch {
      setCopyStatus(
        'Copy is unavailable. Select the reference above and copy it manually.',
      );
    }
  }

  function field(
    name: Exclude<
      Field,
      'confirmed' | 'website' | 'requestType' | 'additional' | 'position'
    >,
    help?: string,
  ) {
    const error = errors[name];
    return (
      <div className="min-w-0">
        <label
          htmlFor={`licence-${name}`}
          className="mb-1.5 block text-sm font-semibold text-[#062B55]"
        >
          {FIELD_LABELS[name]} <span aria-hidden="true">*</span>
          <span className="sr-only"> (required)</span>
        </label>
        <input
          id={`licence-${name}`}
          name={name}
          required
          value={details[name]}
          onChange={(event) => update(name, event.target.value)}
          onBlur={() => validateOnBlur(name)}
          type={name === 'email' ? 'email' : name === 'phone' ? 'tel' : 'text'}
          inputMode={
            name === 'email' ? 'email' : name === 'phone' ? 'tel' : 'text'
          }
          autoComplete={
            name === 'fullName'
              ? 'name'
              : name === 'email'
                ? 'email'
                : name === 'phone'
                  ? 'tel'
                  : name === 'schoolName'
                    ? 'organization'
                    : 'off'
          }
          autoCapitalize={name === 'email' ? 'none' : undefined}
          spellCheck={
            name === 'schoolId' || name === 'machineId' || name === 'email'
              ? false
              : undefined
          }
          minLength={name === 'email' ? 5 : 3}
          maxLength={FIELD_LIMITS[name]}
          placeholder={placeholders[name]}
          aria-invalid={!!error}
          aria-describedby={
            [
              help ? `licence-${name}-help` : '',
              error ? `licence-${name}-error` : '',
            ]
              .filter(Boolean)
              .join(' ') || undefined
          }
          className={inputStyle}
        />
        {help && (
          <p
            id={`licence-${name}-help`}
            className="mt-1.5 text-xs leading-5 text-[#526B85]"
          >
            {help}
          </p>
        )}
        {error && (
          <p
            id={`licence-${name}-error`}
            className="mt-1.5 text-sm text-[#B42318]"
          >
            {error}
          </p>
        )}
      </div>
    );
  }

  const selectedType = REQUEST_TYPES.find(
    (type) => type.value === details.requestType,
  );
  return (
    <dialog
      ref={dialog}
      aria-labelledby="license-title"
      aria-describedby="licence-free"
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled):not([type="hidden"]),select:not(:disabled),textarea:not(:disabled),a[href]',
          ),
        ].filter((control) => control.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first && last) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === last &&
          first
        ) {
          event.preventDefault();
          first.focus();
        }
      }}
      onCancel={(event) => {
        if (busyRef.current) event.preventDefault();
      }}
      onClose={() => {
        const previous = returnFocus.current;
        requestAnimationFrame(() => {
          if (
            previous?.isConnected &&
            previous.getBoundingClientRect().width > 0
          )
            previous.focus();
          else
            document
              .querySelector<HTMLButtonElement>(
                'button[aria-label="Open navigation menu"]',
              )
              ?.focus();
        });
      }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-[860px] overflow-y-auto overscroll-contain rounded-2xl border border-[#DCE8F3] bg-white p-0 text-[#062B55] shadow-[0_24px_80px_rgb(6_43_85/25%)] backdrop:bg-[#062B55]/60"
    >
      <div className="sticky top-0 z-10 border-b border-[#DCE8F3] bg-white px-5 pb-4 pt-5 sm:px-7">
        <div className="flex items-center justify-between gap-3">
          <h2 id="license-title" className="text-xl font-extrabold sm:text-2xl">
            Request Licence
          </h2>
          <button
            type="button"
            aria-label="Close licence request"
            disabled={busy}
            onClick={close}
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-lg text-[#35516F] hover:bg-[#EFF8FF] disabled:opacity-50',
              focusStyle,
            )}
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>
        <p id="licence-free" className="mt-1 text-sm leading-6 text-[#35516F]">
          <strong className="text-[#062B55]">MasterSuite is 100% FREE.</strong>
          <span className="block sm:inline">
            {' '}
            No Subscription. No Monthly Fees. No Hidden Charges.
          </span>
        </p>
        <ol
          aria-label="Licence request progress"
          className="mt-4 grid grid-cols-3 gap-2"
        >
          {['Request Type', 'Request Details', 'Confirmation'].map(
            (label, index) => (
              <li
                key={label}
                aria-current={step === index + 1 ? 'step' : undefined}
                className={cn(
                  'min-w-0 border-t-2 pt-2 text-xs leading-5 sm:text-sm',
                  step >= index + 1
                    ? 'border-[#087DE2] text-[#062B55]'
                    : 'border-[#DCE8F3] text-[#526B85]',
                )}
              >
                <span className="font-bold">Step {index + 1}</span>
                <span className="block">{label}</span>
              </li>
            ),
          )}
        </ol>
      </div>

      <div className="p-5 sm:p-7">
        {step === 1 && (
          <>
            <h3
              ref={stageHeading}
              tabIndex={-1}
              className="text-lg font-extrabold outline-none"
            >
              Choose your request type
            </h3>
            <p className="mt-2 text-sm leading-6 text-[#526B85]">
              Select the option that matches your school. All licences are
              processed manually by MasterSuite Support.
            </p>
            <div className="mt-5 grid gap-3 md:grid-cols-3">
              {REQUEST_TYPES.map((type, index) => {
                const Icon = typeIcons[index];
                return (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => {
                      update('requestType', type.value);
                      setMessage('');
                      setStep(2);
                    }}
                    className={cn(
                      'group flex min-w-0 items-start gap-3 rounded-xl border border-[#B9CEE1] bg-white p-4 text-left transition-colors hover:border-[#087DE2] hover:bg-[#F3FAFF] md:flex-col md:gap-0 md:p-5',
                      focusStyle,
                    )}
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#E4F4FF] text-[#087DE2] md:mb-4">
                      <Icon aria-hidden="true" className="size-6" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-extrabold text-[#062B55]">
                        {type.title}
                      </span>
                      <span className="mt-1 block text-sm leading-5 text-[#526B85] md:mt-2 md:leading-6">
                        {type.description}
                      </span>
                      <span
                        aria-hidden="true"
                        className="mt-4 hidden items-center gap-2 text-sm font-bold text-[#087DE2] md:flex"
                      >
                        Continue <ArrowRight className="size-4" />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        {step === 2 && (
          <form onSubmit={submit} noValidate aria-busy={busy}>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h3
                ref={stageHeading}
                tabIndex={-1}
                className="text-lg font-extrabold outline-none"
              >
                {selectedType?.title} — Request Details
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setStep(1);
                  setMessage('');
                }}
                className={cn(
                  'inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-[#087DE2] hover:bg-[#EFF8FF] disabled:opacity-50',
                  focusStyle,
                )}
              >
                <ArrowLeft aria-hidden="true" className="size-4" />
                Change type
              </button>
            </div>
            <p className="mb-5 text-sm text-[#526B85]">
              Paste your details from MasterSuite, or type them yourself. Boxes
              marked * are required.
            </p>
            <input
              type="hidden"
              name="requestType"
              value={details.requestType}
            />
            <div
              ref={feedback}
              tabIndex={-1}
              role={message ? 'alert' : undefined}
              className={cn(
                'outline-none',
                message &&
                  'mb-5 rounded-lg border border-[#E8C2BE] bg-[#FFF8F7] p-4 text-sm text-[#8B241C]',
              )}
            >
              {message && <p className="font-semibold">{message}</p>}
              {notSent && (
                <>
                  <p className="mt-1">
                    Your request was not sent. What you typed is still here. Try
                    again, or send it to us in one of these ways:
                  </p>
                  <OtherWays
                    details={details}
                    title="MasterSuite licence request"
                  />
                </>
              )}
              {!!Object.values(errors).filter(Boolean).length && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {(Object.entries(errors) as [Field, string | undefined][])
                    .filter(([, error]) => error)
                    .map(([name, error]) => (
                      <li key={name}>
                        <button
                          type="button"
                          className="text-left underline underline-offset-2"
                          onClick={() =>
                            document.getElementById('licence-' + name)?.focus()
                          }
                        >
                          {error}
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
            <fieldset
              disabled={busy}
              className="min-w-0 space-y-6 disabled:opacity-70"
            >
              <div className="rounded-xl bg-[#EFF8FF] p-4">
                <label
                  htmlFor="licence-paste"
                  className="flex items-center gap-2 text-sm font-bold text-[#062B55]"
                >
                  <ClipboardPaste
                    aria-hidden="true"
                    className="size-5 shrink-0 text-[#087DE2]"
                  />
                  Paste your activation details here (optional)
                </label>
                <p
                  id="licence-paste-help"
                  className="mt-1 text-sm leading-6 text-[#526B85]"
                >
                  {details.requestType === 'Transfer'
                    ? 'On the new computer, click Copy Activation Details in MasterSuite, then paste.'
                    : 'In MasterSuite click Copy Activation Details, then paste.'}
                </p>
                <textarea
                  id="licence-paste"
                  rows={3}
                  maxLength={3000}
                  autoComplete="off"
                  spellCheck={false}
                  value={pasted}
                  onChange={(event) => paste(event.target.value)}
                  aria-describedby="licence-paste-help licence-paste-note"
                  className={cn(inputStyle, 'mt-2')}
                />
                <output
                  id="licence-paste-note"
                  aria-live="polite"
                  className="mt-1 block text-sm font-semibold text-[#35516F]"
                >
                  {pasteNote}
                </output>
              </div>
              <fieldset className="min-w-0">
                <legend className="mb-3 text-base font-extrabold">
                  Your school
                </legend>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  {field('schoolName')}
                  {field('location')}
                  {field(
                    'schoolId',
                    'Shown on the activation screen. If it is missing, click Set Missing School ID there.',
                  )}
                  {field(
                    'machineId',
                    details.requestType === 'Transfer'
                      ? 'Shown on the activation screen of the new computer.'
                      : 'Shown on the activation screen of the computer you want to license.',
                  )}
                </div>
                <p className="mt-3 text-xs leading-5 text-[#526B85]">
                  IDs are checked for formatting. School identity and licence
                  eligibility are reviewed manually.
                </p>
              </fieldset>
              <fieldset className="min-w-0">
                <legend className="mb-3 text-base font-extrabold">
                  Your contact details
                </legend>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  {field('fullName')}
                  <div>
                    <label
                      htmlFor="licence-position"
                      className="mb-1.5 block text-sm font-semibold"
                    >
                      Position in School <span aria-hidden="true">*</span>
                      <span className="sr-only"> (required)</span>
                    </label>
                    <select
                      id="licence-position"
                      name="position"
                      required
                      value={details.position}
                      onChange={(event) =>
                        update('position', event.target.value)
                      }
                      onBlur={() => validateOnBlur('position')}
                      aria-invalid={!!errors.position}
                      aria-describedby={
                        errors.position ? 'licence-position-error' : undefined
                      }
                      className={inputStyle}
                    >
                      <option value="" disabled>
                        Select your position
                      </option>
                      {POSITIONS.map((position) => (
                        <option key={position}>{position}</option>
                      ))}
                    </select>
                    {errors.position && (
                      <p
                        id="licence-position-error"
                        className="mt-1.5 text-sm text-[#B42318]"
                      >
                        {errors.position}
                      </p>
                    )}
                  </div>
                  {field(
                    'email',
                    'Use an email address you check regularly. Your activation licence will be sent here after processing.',
                  )}
                  {field('phone')}
                </div>
              </fieldset>
              <div>
                <label
                  htmlFor="licence-additional"
                  className="mb-1.5 block text-sm font-semibold"
                >
                  Additional Information (optional)
                </label>
                <textarea
                  id="licence-additional"
                  name="additional"
                  maxLength={1000}
                  rows={3}
                  value={details.additional}
                  onChange={(event) => update('additional', event.target.value)}
                  onBlur={() => validateOnBlur('additional')}
                  placeholder="Anything else we should know. Do not include passwords or student records."
                  aria-invalid={!!errors.additional}
                  aria-describedby={
                    errors.additional ? 'licence-additional-error' : undefined
                  }
                  className={inputStyle}
                />
                {errors.additional && (
                  <p
                    id="licence-additional-error"
                    className="mt-1.5 text-sm text-[#B42318]"
                  >
                    {errors.additional}
                  </p>
                )}
              </div>
              <div hidden aria-hidden="true">
                <label>
                  Website
                  <input
                    name="website"
                    value={details.website}
                    onChange={(event) => update('website', event.target.value)}
                    tabIndex={-1}
                    autoComplete="off"
                  />
                </label>
              </div>
              <div>
                <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-2 text-sm leading-6">
                  <input
                    id="licence-confirmed"
                    type="checkbox"
                    name="confirmed"
                    value="yes"
                    required
                    checked={details.confirmed === 'yes'}
                    onChange={(event) =>
                      update('confirmed', event.target.checked ? 'yes' : '')
                    }
                    aria-invalid={!!errors.confirmed}
                    aria-describedby={
                      errors.confirmed ? 'licence-confirmed-error' : undefined
                    }
                    className="mt-1 size-4 shrink-0 accent-[#087DE2]"
                  />
                  <span>
                    I confirm that the information provided is accurate and may
                    be used to process my licence request.{' '}
                    <span aria-hidden="true">*</span>
                  </span>
                </label>
                {errors.confirmed && (
                  <p
                    id="licence-confirmed-error"
                    className="mt-1 text-sm text-[#B42318]"
                  >
                    {errors.confirmed}
                  </p>
                )}
              </div>
            </fieldset>
            <button
              type="submit"
              disabled={busy}
              className={cn(
                'mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#062B55] px-5 py-3 text-sm font-bold text-white hover:bg-[#0B3F75] disabled:cursor-wait disabled:opacity-70 sm:w-auto',
                focusStyle,
              )}
            >
              {busy ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <KeyRound aria-hidden="true" className="size-4" />
              )}
              {busy ? 'Saving your request…' : 'Send Licence Request'}
            </button>
            <output
              aria-live="polite"
              className="mt-2 block text-sm text-[#526B85]"
            >
              {busy
                ? 'Please wait while we securely record your request. Do not submit it again.'
                : ''}
            </output>
          </form>
        )}

        {step === 3 && receipt && (
          <>
            <CheckCircle2
              aria-hidden="true"
              className="mb-4 size-11 text-[#087DE2]"
            />
            <h3
              ref={stageHeading}
              tabIndex={-1}
              className="text-2xl font-extrabold outline-none"
            >
              Licence Request Received
            </h3>
            <p className="mt-3 text-sm leading-6 text-[#35516F]">
              Thank you for choosing MasterSuite. Your licence request has been
              successfully received and is awaiting processing.
            </p>
            {receipt.duplicate && (
              <p className="mt-3 text-sm leading-6 text-[#526B85]">
                This request was already recorded. The same reference is shown
                below; no second request was created. If you need to change it,
                send us a message:
              </p>
            )}
            {!receipt.supportNotified && (
              <p className="mt-3 rounded-lg border border-[#F0C36B] bg-[#FFF8E6] p-3 text-sm leading-6 text-[#5C4300]">
                Your request is saved, but the email to MasterSuite Support did
                not go through. Please also send it in one of these ways:
              </p>
            )}
            {(receipt.duplicate || !receipt.supportNotified) &&
              submitted.current && (
                <OtherWays
                  details={submitted.current}
                  title={`MasterSuite licence request ${receipt.reference}`}
                />
              )}
            <dl className="mt-5 grid gap-4 rounded-xl border border-[#DCE8F3] bg-[#F5FAFF] p-4 text-sm sm:grid-cols-2 sm:p-5">
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-[#526B85]">Request Reference</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="select-all break-all text-base font-bold">
                    {receipt.reference}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copyReference()}
                    className={cn(
                      'inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-bold text-[#087DE2] hover:bg-white',
                      focusStyle,
                    )}
                  >
                    {copyStatus === 'Reference copied.' ? (
                      <Check aria-hidden="true" className="size-4" />
                    ) : (
                      <Copy aria-hidden="true" className="size-4" />
                    )}
                    Copy Reference
                  </button>
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-[#526B85]">School Name</dt>
                <dd className="mt-1 break-words font-semibold">
                  {submitted.current?.schoolName}
                </dd>
              </div>
              <div>
                <dt className="text-[#526B85]">Request Type</dt>
                <dd className="mt-1 font-semibold">
                  {
                    REQUEST_TYPES.find(
                      (type) => type.value === submitted.current?.requestType,
                    )?.title
                  }
                </dd>
              </div>
              <div className="min-w-0 sm:col-span-2">
                <dt className="text-[#526B85]">Registered Email Address</dt>
                <dd className="mt-1 break-all font-semibold">
                  {submitted.current?.email}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[#526B85]">
                  Expected Licence Delivery Time
                </dt>
                <dd className="mt-1 font-semibold">
                  0–1 hour{' '}
                  <span className="font-normal text-[#526B85]">
                    — an estimate, not a guaranteed deadline.
                  </span>
                </dd>
              </div>
            </dl>
            <output
              aria-live="polite"
              className="mt-3 block text-sm text-[#35516F]"
            >
              {copyStatus}
            </output>
            <p className="mt-4 text-sm leading-6 text-[#35516F]">
              Your activation licence will be sent to your registered email
              address once processed.
            </p>
            <p className="mt-2 text-sm leading-6 text-[#526B85]">
              {receipt.confirmationEmail === 'accepted'
                ? 'We have sent you an email now. If you do not see it, check your spam folder.'
                : 'Your request is saved, but your confirmation email has not been sent yet. Please write down the reference.'}
            </p>
            {receipt.canRetryNotifications && (
              <div className="mt-3">
                <button
                  type="button"
                  disabled={busy || !retryReady}
                  onClick={() => {
                    if (submitted.current && Date.now() >= retryAt)
                      void send(submitted.current, true);
                  }}
                  className={cn(
                    'min-h-11 rounded-lg border border-[#A9BED4] px-4 text-sm font-bold text-[#087DE2] hover:bg-[#EFF8FF] disabled:opacity-60',
                    focusStyle,
                  )}
                >
                  {busy ? 'Retrying notification…' : 'Retry email notification'}
                </button>
                {!retryReady && (
                  <p className="mt-2 text-xs text-[#526B85]">
                    Please wait about a minute before retrying. A retry keeps
                    the same request reference.
                  </p>
                )}
              </div>
            )}
            <div
              ref={feedback}
              tabIndex={-1}
              role={message ? 'alert' : undefined}
              className="mt-3 text-sm text-[#8B241C] outline-none"
            >
              {message}
            </div>
            <p className="mt-4 text-sm leading-6 text-[#35516F]">
              For assistance, contact MasterSuite Support on{' '}
              <a
                className="font-bold underline underline-offset-2"
                href={MASTER_SUITE_SUPPORT_TEL}
              >
                020 949 2966
              </a>
              .
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={close}
              className={cn(
                'mt-5 min-h-11 rounded-lg bg-[#062B55] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#0B3F75] disabled:opacity-60',
                focusStyle,
              )}
            >
              Close
            </button>
          </>
        )}
        <p className="mt-6 border-t border-[#DCE8F3] pt-4 text-sm leading-6 text-[#526B85]">
          Need assistance?{' '}
          <a
            className="break-all font-semibold text-[#087DE2] underline underline-offset-2"
            href={MASTER_SUITE_SUPPORT_MAILTO}
          >
            {MASTER_SUITE_SUPPORT_EMAIL}
          </a>{' '}
          ·{' '}
          <a
            href={MASTER_SUITE_SUPPORT_TEL}
            className="whitespace-nowrap underline underline-offset-2"
          >
            020 949 2966
          </a>
        </p>
      </div>
    </dialog>
  );
}
