'use client';

import { useState } from 'react';

type ContactField = 'email' | 'tel';
type Contacts = {
  select: (fields: ContactField[], options: { multiple: false }) => Promise<Partial<Record<ContactField, string[]>>[]>;
};

export default function ContactChoice({
  kind,
  onChoose,
}: {
  kind: 'email' | 'whatsapp';
  onChoose: (recipient: string) => void;
}) {
  const [choices, setChoices] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const picker = typeof navigator !== 'undefined' && (navigator as Navigator & { contacts?: Contacts }).contacts;
  if (!picker || !picker.select) return null;
  const field = kind === 'email' ? 'email' : 'tel';

  async function choose(picker: Contacts) {
    setChoices([]);
    setMessage('');
    try {
      const [contact] = await picker.select([field], { multiple: false });
      if (!contact) return;
      const values = [...new Set((contact[field] ?? []).map((value) => value.trim()).filter(Boolean))];
      if (values.length === 1) onChoose(values[0]);
      else if (values.length > 1) setChoices(values);
      else setMessage(`Enter the ${kind === 'email' ? 'email address' : 'phone number'} for this contact.`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError'))
        setMessage('The contact picker is unavailable. Enter the recipient above.');
    }
  }

  return (
    <div>
      <button className="link" type="button" onClick={() => void choose(picker)}>Choose from contacts</button>
      {choices.length > 0 && (
        <label>
          {kind === 'email' ? 'Choose email address' : 'Choose phone number'}
          <select defaultValue="" onChange={(event) => {
            onChoose(event.target.value);
            setChoices([]);
          }}>
            <option value="" disabled>Select one</option>
            {choices.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}
