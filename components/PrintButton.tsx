'use client';
export default function PrintButton({ label }: { label: string }) {
  return <button className="cert-print" onClick={() => window.print()}>{label}</button>;
}
