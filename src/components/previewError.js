// What a preview says when a file, or its PDF rendition, does not load.
export const LOAD_FAILED = 'Could not load this file.';
const MAX = 200;

/**
 * The server's own short sentence from a failed JSON answer: `error.message`, else `detail`, when it is a
 * string. One line, at most 200 characters, and always drawn as text. '' for anything else.
 */
export async function serverMessage(res) {
  try {
    if (!/^application\/([\w.-]+\+)?json\s*(;|$)/i.test(res.headers.get('content-type') || '')) return '';
    const body = await res.json();
    const said = [body?.error?.message, body?.detail].find((m) => typeof m === 'string' && m.trim());
    const line = Array.from((said || '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim());
    return line.length > MAX ? `${line.slice(0, MAX - 1).join('').trimEnd()}…` : line.join('');
  } catch {
    return '';
  }
}

/** The error to throw for a failed answer. `shown` is the sentence a person may read; without it the preview keeps its own. */
export async function loadFailure(res, showServerError) {
  const e = new Error(`${res.status}`);
  e.shown = showServerError ? await serverMessage(res) : '';
  return e;
}
