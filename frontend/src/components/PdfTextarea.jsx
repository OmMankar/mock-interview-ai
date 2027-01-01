import { useId, useState } from 'react';
import { ENV, envNumber } from '../app/env.js';


const TONE_CLASS = {
  red: 'text-red-600',
  gray: 'text-gray-600',
  amber: 'text-amber-700',
  green: 'text-green-700',
};

/// A JD/resume field: a textarea plus an "Upload PDF" control that extracts
/// text into the textarea. The text stays editable after extraction.
export function PdfTextarea({ label, value, onChange, onReading, rows = 6, placeholder, className = '' }) {
  const id = useId();
  const [status, setStatus] = useState(null);

  async function readFile(file) {
    if (!file || status?.tone === 'gray') return;
    if (file.type !== ENV.PDF_ACCEPTED_MIME_TYPE) {
      setStatus({ tone: 'red', text: '✗ Please select a PDF file.' });
      return;
    }
    onReading?.(true);
    setStatus({ tone: 'gray', text: `Reading ${file.name}...` });
    try {
      const { extractTextFromPDF } = await import('../services/pdf-parser.service.js');
      const text = await extractTextFromPDF(file);
      if (!text || text.length < envNumber('PDF_MIN_EXTRACTED_TEXT_LENGTH')) {
        setStatus({ tone: 'amber', text: 'Could not extract much text. If this is a scanned PDF (image), please paste the text manually.' });
        return;
      }
      onChange(text);
      setStatus({ tone: 'green', text: `✓ Loaded ${file.name} — ${text.length} characters extracted. Review the text above and edit if needed.` });
    } catch (e) {
      console.error(e);
      setStatus({ tone: 'red', text: `✗ Failed to read PDF: ${e.message}` });
    } finally {
      onReading?.(false);
    }
  }

  return (
    <div className={className} onDragOver={event => event.preventDefault()} onDrop={event => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      readFile(event.dataTransfer.files[0]);
    }}>
      <div className="flex items-center justify-between mb-2">
        <label htmlFor={id} className="block text-sm font-semibold">{label}</label>
        <label className="focus-within:ring-2 text-sm text-indigo-700 cursor-pointer hover:underline">
          Upload PDF
          <input disabled={status?.tone === 'gray'} type="file" accept={ENV.PDF_ACCEPTED_MIME_TYPE} className="sr-only" aria-label={`Upload PDF for ${label}`} onChange={event => { readFile(event.target.files[0]); event.target.value = ''; }} />
        </label>
      </div>
      <textarea id={id} readOnly={status?.tone === 'gray'}
        className="textarea"
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
      <p className="text-sm text-slate-600">{value.trim() ? value.trim().split(/\s+/).filter(word => /[A-Za-z]/.test(word)).length : 0} words · Drop a PDF here or paste text</p>
      <div role="status" className="text-xs text-gray-500 mt-1">
        {status && <span className={TONE_CLASS[status.tone]}>{status.text}</span>}
      </div>
    </div>
  );
}
