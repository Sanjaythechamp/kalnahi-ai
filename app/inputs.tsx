import { useEffect, useRef, useState } from "react";
import {
  Mic,
  Square,
  Upload,
  AudioLines,
  Trash2,
  ChevronDown,
} from "lucide-react";
import { Brand, Orb, Symbol } from "./ui";
import ContactChoice from "./ContactChoice";
import {
  type Action,
  type RequestInfo,
  type Offer,
  labels,
  kinds,
  clock,
  pretty,
  addDays,
  dayIST,
  emailOk,
  internationalPhone,
  preferredWindow,
  recipientName,
  instagramUser,
  reelParts,
  reelDetails,
  reelLink,
  isMessage,
} from "../lib/core";

export class ClientError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
import { currentUser } from "./identity";
import { recordUsage } from "../lib/usage";
export async function api<T>(path: string, data: object = {}): Promise<T> {
  const user = currentUser();
  const response = await performRequest<T>(path, data);
  recordUsage(user, path, response);
  return response;
}
async function performRequest<T>(path: string, data: object): Promise<T> {
  const form = data instanceof FormData;
  const res = await fetch("/api/" + path, {
    method: "POST",
    cache: "no-store",
    headers: {
      "x-kn-user": currentUser() || "",
      "x-kalnahi": "1",
      ...(form ? {} : { "Content-Type": "application/json" }),
    },
    body: form ? data : JSON.stringify(data),
  });
  const payload = await res
    .json()
    .catch(() => ({ error: "Server unavailable. Please retry." }));
  if (!res.ok || payload.error)
    throw new ClientError(payload.error || "Request failed.", res.status);
  return payload;
}
export function errorOf(e: unknown) {
  return e instanceof Error ? e.message : "Please retry.";
}
export function Field({
  label,
  value,
  update,
  type = "text",
  max = 180,
  placeholder = "",
  required = false,
  hint = "",
}: {
  label: string;
  hint?: string;
  value: string;
  update: (s: string) => void;
  type?: string;
  max?: number;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label className="field">
      {label}
      {hint && <small className="hint">{hint}</small>}
      {type === "textarea" ? (
        <textarea
          rows={3}
          maxLength={max}
          required={required}
          placeholder={placeholder}
          value={value}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          required={required}
          autoComplete="off"
          type={type}
          maxLength={max}
          value={value}
          placeholder={placeholder}
          onChange={(e) => update(e.target.value)}
        />
      )}
    </label>
  );
}
export type Suggestion = string | { label: string; value: string };
// The reel to send and an optional line to go with it.
export function ReelFields({
  details,
  update,
}: {
  details: string;
  update: (details: string) => void;
}) {
  const { link, note } = reelParts(details);
  // Keep whatever is being typed in the link box until it becomes a valid reel link.
  const [typing, setTyping] = useState(link);
  const shown = link || typing;
  return (
    <>
      <Field
        label="Reel link"
        type="url"
        max={400}
        hint="In Instagram, open the reel, tap Share, then Copy link. Paste it here."
        placeholder="https://www.instagram.com/reel/…"
        value={shown}
        update={(v) => {
          setTyping(v);
          update(reelDetails(reelLink(v), note));
        }}
      />
      {shown.trim() && !link && (
        <small className="error">
          This is not an Instagram reel or post link yet.
        </small>
      )}
      <Field
        label="Note to send with it (optional)"
        max={300}
        placeholder="e.g. Ye dekh 😂"
        value={note}
        update={(v) => update(reelDetails(link, v))}
      />
    </>
  );
}
// Optional time to be reminded to send a message. Both empty means no reminder.
// The reminder time of a message draft, or of a task when `task` is set.
export function SendTime({
  item,
  change,
  task = false,
}: {
  item: Pick<Action, "date" | "time">;
  change: (v: Partial<Pick<Action, "date" | "time">>) => void;
  task?: boolean;
}) {
  return (
    <div className="stack sendtime">
      <div className="formgrid two">
        <Field
          label={task ? "Remind me on" : "Remind me to send on"}
          type="date"
          value={item.date}
          update={(date) => change({ date })}
        />
        <Field
          label="At (IST)"
          type="time"
          value={item.time}
          update={(time) => change({ time })}
        />
      </div>
      <small className="hint">
        {task
          ? item.date && item.time
            ? "kalNahi reminds you at this time and calls you in this tab if you do not respond. You can turn the call off in the task."
            : "Optional. Add a date and a time to get a reminder and a call."
          : item.date && item.time
            ? "kalNahi will remind you at this time with a Send button. You press Send yourself."
            : "Optional. Leave empty to send whenever you like."}
      </small>
    </div>
  );
}
export function RecipientField({
  kind,
  value,
  update,
  name = "",
  title = "",
  suggestions = [],
}: {
  kind: "email" | "whatsapp" | "instagram";
  value: string;
  update: (recipient: string) => void;
  name?: string;
  title?: string;
  suggestions?: Suggestion[];
}) {
  const email = kind === "email";
  const typed = value.trim().toLowerCase();
  const seen = new Set<string>();
  const matches = suggestions
    .map((s) => (typeof s === "string" ? { label: s, value: s } : s))
    .filter(
      (s) =>
        s.value.toLowerCase() !== typed &&
        (s.value.toLowerCase().includes(typed) || s.label.toLowerCase().includes(typed)) &&
        !seen.has(s.value) &&
        seen.add(s.value),
    )
    .slice(0, 6);
  const insta = kind === "instagram";
  const what = email
    ? "email address"
    : insta
      ? "Instagram username"
      : "WhatsApp number";
  const about = title.trim() ? " “" + title.trim() + "”" : "";
  return (
    <>
      <Field
        type={email ? "email" : insta ? "text" : "tel"}
        label={name ? name + "’s " + what : "Recipient’s " + what}
        hint={
          insta
            ? "The reel goes to this Instagram account. Type the username without @."
            : (email ? "The email" : "The message") +
              about +
              " goes to this " +
              (email ? "address" : "number") +
              (name ? "" : ", the person you are writing to") +
              (email ? "." : ". Include the country code.")
        }
        placeholder={
          email
            ? "e.g. " + (name ? name.toLowerCase() : "name") + "@gmail.com"
            : insta
              ? "e.g. " + (name ? name.toLowerCase() : "rahul") + ".official"
              : "e.g. +91 98765 43210"
        }
        max={254}
        value={value}
        update={update}
      />
      {matches.length > 0 && (
        <div className="suggest" role="group" aria-label="Suggestions">
          <small>Tap to fill</small>
          {matches.map((s) => (
            <button key={s.value} type="button" className="chip" onClick={() => update(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
      )}
      {kind !== "instagram" && (
        <ContactChoice key={kind} kind={kind} onChoose={update} />
      )}
    </>
  );
}
export function SlotFields({
  item,
  change,
}: {
  item: Pick<Action, "date" | "time" | "minutes">;
  change: (v: Partial<Pick<Action, "date" | "time" | "minutes">>) => void;
}) {
  return (
    <div className="formgrid">
      <Field
        label="Date"
        type="date"
        value={item.date}
        update={(date) => change({ date })}
      />
      <Field
        label="Time (IST)"
        type="time"
        value={item.time}
        update={(time) => change({ time })}
      />
      <Field
        label="Minutes"
        type="number"
        value={String(item.minutes || "")}
        update={(v) => change({ minutes: Number(v) })}
      />
    </div>
  );
}
export function Editor({
  item,
  index,
  change,
  remove,
  me = "",
  contacts,
}: {
  item: Action;
  index: number;
  change: (a: Action) => void;
  remove: () => void;
  me?: string;
  contacts?: {
    email: Suggestion[];
    whatsapp: Suggestion[];
    instagram: Suggestion[];
  };
}) {
  const patch = (v: Partial<Action>) => change({ ...item, ...v });
  // What still has to be filled in before this action can be approved.
  const missing = !item.title.trim()
    ? "Add a title"
    : item.kind === "email" && !emailOk(item.recipient)
      ? "Add the email address"
      : item.kind === "whatsapp" && !internationalPhone(item.recipient)
        ? "Add the WhatsApp number"
        : item.kind === "instagram" && !instagramUser(item.recipient)
          ? "Add the Instagram username"
          : item.kind === "instagram" && !reelParts(item.details).link
            ? "Paste the reel link"
            : item.kind === "event" && (!item.date || !item.time)
          ? "Choose the date and time"
          : (item.kind === "email" || item.kind === "whatsapp") &&
              !item.details.trim()
            ? "Write the message"
            : "";
  const fact =
    item.kind === "event"
      ? pretty(item.date) +
        " · " +
        clock(item.time) +
        " · " +
        item.minutes +
        " min"
      : item.kind === "instagram"
        ? "Reel for @" + item.recipient
        : item.kind === "email" || item.kind === "whatsapp"
        ? "Draft to " + item.recipient
        : item.kind === "service"
          ? (preferredWindow(item.details)?.label ?? "Request to a provider")
          : item.date && item.time
            ? pretty(item.date) + " · " + clock(item.time) + " · kalNahi will call"
            : item.date
              ? "Reminder on " + pretty(item.date)
              : "Saved to your tasks";
  // Start open only when something is missing. Stay open while the person is typing.
  const [open, setOpen] = useState(!!missing);
  return (
    <div className={"plan stack" + (missing ? " needs" : "")}>
      <div className="planhead">
        <button
          type="button"
          className="plansum"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Symbol kind={item.kind} />
          <span>
            <small>
              {index + 1} · {labels[item.kind]}
            </small>
            <b>{item.title || "New action"}</b>
            <em>{missing || fact}</em>
          </span>
          <ChevronDown className={open ? "turn" : ""} />
        </button>
        <button
          type="button"
          className="icon"
          aria-label="Remove action"
          onClick={remove}
        >
          <Trash2 />
        </button>
      </div>
      {open && (
        <>
          <label className="field">
            Action type
            <select
              value={item.kind}
              onChange={(e) =>
                patch({ kind: e.target.value as Action["kind"] })
              }
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={item.kind === "email" ? "Subject" : "Title"}
            placeholder={
              item.kind === "email"
                ? "e.g. Meeting tomorrow at 10"
                : item.kind === "whatsapp"
                  ? "Short name for this message, e.g. Running late"
                  : item.kind === "event"
                    ? "e.g. Portfolio focus time"
                    : item.kind === "service"
                      ? "e.g. RO service visit"
                      : "e.g. Call mummy"
            }
            value={item.title}
            update={(title) => patch({ title })}
          />
          {item.kind === "event" && <SlotFields item={item} change={patch} />}
          {isMessage(item.kind) && (
            <RecipientField
              kind={item.kind as "email" | "whatsapp" | "instagram"}
              value={item.recipient}
              update={(recipient) => patch({ recipient })}
              name={recipientName(item, me)}
              title={item.title}
              suggestions={
                contacts?.[item.kind as "email" | "whatsapp" | "instagram"]
              }
            />
          )}
          {item.kind === "instagram" && (
            <ReelFields details={item.details} update={(details) => patch({ details })} />
          )}
          {isMessage(item.kind) && <SendTime item={item} change={patch} />}
          {item.kind === "task" && <SendTime task item={item} change={patch} />}
          {item.kind !== "instagram" && (item.details || item.kind !== "event") && (
            <Field
              type="textarea"
              label={
                item.kind === "email" || item.kind === "whatsapp"
                  ? "Message"
                  : item.kind === "service"
                    ? "Instructions visible to provider"
                    : "Notes"
              }
              placeholder={
                item.kind === "email" || item.kind === "whatsapp"
                  ? "Write what you want to say"
                  : item.kind === "service"
                    ? "e.g. Visit between 10 AM and 1 PM, no charge approved"
                    : "Anything you want to remember about this"
              }
              value={item.details}
              max={1600}
              update={(details) => patch({ details })}
            />
          )}
          {item.kind === "service" && (
            <small>
              Creates a private link that expires after two days. Only free
              visits can be confirmed. Leave out private details.
            </small>
          )}
        </>
      )}
    </div>
  );
}
export function Voice({
  connected,
  language,
  submit,
  local,
  seed,
}: {
  connected: boolean;
  language: string;
  submit: (s: string) => void;
  local: () => void;
  seed: string;
}) {
  const rec = useRef<MediaRecorder | null>(null),
    closed = useRef(false);
  const [mode, setMode] = useState<
    "idle" | "requesting" | "live" | "loading" | "review"
  >("idle");
  const [text, setText] = useState(""),
    [err, error] = useState(""),
    [elapsed, seconds] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
      if (rec.current) {
        rec.current.onstop = null;
        rec.current.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
      }
    };
  }, []);
  useEffect(() => {
    if (mode !== "live") return;
    const timer = setInterval(() => seconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [mode]);
  useEffect(() => {
    if (elapsed >= 28 && rec.current?.state === "recording") rec.current.stop();
  }, [elapsed]);
  async function upload(f: File) {
    error("");
    setMode("loading");
    try {
      if (f.size > 5242880 || !f.size)
        throw Error("Choose a nonempty clip under 5 MB.");
      const form = new FormData();
      form.append("file", f);
      const { text } = await api<{ text: string }>("transcribe", form);
      setText(text);
      setMode("review");
    } catch (e) {
      error(errorOf(e));
      setMode("idle");
    }
  }
  async function record() {
    error("");
    setMode("requesting");
    seconds(0);
    let stream: MediaStream | undefined;
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw Error("Try uploading a short audio clip instead.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((t) => MediaRecorder.isTypeSupported(t));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      rec.current = recorder;
      const parts: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
        if (!closed.current)
          void upload(
            new File(parts, "audio", { type: recorder.mimeType.split(";")[0] }),
          );
      };
      recorder.start();
      setMode("live");
    } catch (e) {
      stream?.getTracks().forEach((t) => t.stop());
      error(
        "Microphone unavailable. You can upload a clip or type your request.",
      );
      setMode("idle");
    }
  }
  return (
    <div className={"voicebody " + (mode === "live" ? "live" : "")}>
      <Orb />
      <div className="eyebrow">
        <AudioLines />
        {connected ? "Saaras v4 · " + language : "Voice"}
      </div>
      <h1>
        {
          {
            idle: "What can I take care of?",
            requesting: "Waiting for microphone…",
            live: "Listening · " + elapsed + "s",
            loading: "Transcribing…",
            review: "Check your request",
          }[mode]
        }
      </h1>
      {mode === "idle" && (
        <p className="muted">
          {connected
            ? "Speak in Hindi, English or a mix of both."
            : "Voice transcription is currently unavailable. You can still type your request."}
        </p>
      )}
      {mode === "review" && (
        <textarea
          rows={3}
          className="editbox"
          aria-label="Transcript"
          maxLength={1600}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      {err && (
        <div className="error" role="alert">
          {err}
        </div>
      )}
      <div className="actions">
        {mode === "idle" &&
          (connected ? (
            <>
              <button className="primary" onClick={record}>
                <Mic />
                Record
              </button>
              <button className="chip" onClick={() => file.current?.click()}>
                <Upload />
                Upload clip
              </button>
            </>
          ) : (
            <>
              <button
                className="chip"
                onClick={() => {
                  setText(seed);
                  setMode("review");
                }}
              >
                Try text
              </button>
            </>
          ))}
        {mode === "live" && (
          <button className="primary" onClick={() => rec.current?.stop()}>
            <Square />
            Stop and transcribe
          </button>
        )}
        {mode === "review" && (
          <>
            <button
              className="primary"
              disabled={!text.trim()}
              onClick={() => submit(text)}
            >
              Create plan
            </button>
            <button className="chip" onClick={() => setMode("idle")}>
              Start over
            </button>
          </>
        )}
      </div>
      <input
        type="file"
        hidden
        ref={file}
        accept="audio/webm,audio/mp4,audio/mpeg,audio/ogg,audio/wav"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f);
          e.target.value = "";
        }}
      />
      {mode === "idle" && (
        <button className="link" onClick={local}>
          Type instead
        </button>
      )}
      {connected && (
        <small className="note">
          Recording stops at 28 seconds. Completed clips go to Sarvam. Closing
          while recording discards the clip.
        </small>
      )}
    </div>
  );
}
export function ProviderView({ id, access }: { id: string; access: string }) {
  const [request, set] = useState<RequestInfo>(),
    [err, error] = useState(""),
    [busy, working] = useState(false);
  const [offer, change] = useState<Offer>({
    date: addDays(dayIST(), 1),
    time: "12:00",
    minutes: 60,
    fee: 0,
    note: "",
  });
  async function submit(op: string) {
    working(true);
    error("");
    try {
      const { info } = await api<{ info: RequestInfo }>("service", {
        op,
        id,
        key: access,
        version: request?.version,
        offer: op === "offer" ? offer : undefined,
      });
      set(info);
    } catch (e) {
      error(errorOf(e));
    } finally {
      working(false);
    }
  }
  useEffect(() => {
    void submit("read");
  }, []);
  return (
    <main className="provider">
      <Brand />
      <div className="card pad stack">
        <div className="between">
          <span className="tag purple">Provider view · Private request</span>
          <button
            className="link"
            disabled={busy}
            onClick={() => submit("read")}
          >
            Refresh
          </button>
        </div>
        {err && (
          <div role="alert" className="error">
            {err}
          </div>
        )}
        {request && (
          <>
            <h2>{request.title}</h2>
            <p className="text">{request.details}</p>
            {request.offer && (
              <p className="info">
                Offer · {pretty(request.offer.date)} at{" "}
                {clock(request.offer.time)} IST · {request.offer.minutes} min ·
                ₹{request.offer.fee}
              </p>
            )}
            {request.response && (
              <p className="text">Customer response · {request.response}</p>
            )}
            {request.phase === "confirmed" ? (
              <b>Free visit confirmed · {request.reference}</b>
            ) : request.phase === "declined" ? (
              <b>Request closed</b>
            ) : (
              <>
                <p className="note">
                  {request.phase === "offered"
                    ? "Offer sent. Refresh to see the response, or replace your offer below."
                    : "Propose a visit to the customer. Submitting a time lets them accept this offer."}
                </p>
                <SlotFields
                  item={offer}
                  change={(v) => change({ ...offer, ...v })}
                />
                <Field
                  label="Visit fee in rupees"
                  type="number"
                  value={String(offer.fee)}
                  update={(v) => change({ ...offer, fee: Number(v) })}
                />
                <Field
                  label="Note for the customer"
                  max={400}
                  value={offer.note}
                  update={(note) => change({ ...offer, note })}
                />
                <div className="actions">
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() => submit("offer")}
                  >
                    Submit offer
                  </button>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() => submit("decline")}
                  >
                    Decline
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
