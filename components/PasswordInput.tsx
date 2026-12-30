'use client';
import { useState } from 'react';

// A password box with a show/hide button, so a mistyped or auto-filled password can be checked on a phone.
export default function PasswordInput({ id, name, autoComplete, minLength, show, hide }: {
  id: string; name: string; autoComplete: string; minLength?: number; show: string; hide: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="pw">
      <input id={id} name={name} type={visible ? 'text' : 'password'} autoComplete={autoComplete} minLength={minLength}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
      <button type="button" className="pw-toggle" onClick={() => setVisible((v) => !v)} aria-pressed={visible}>
        {visible ? hide : show}
      </button>
    </span>
  );
}
