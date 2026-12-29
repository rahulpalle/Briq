const questionLimit = 500;
const historyLimit = 8;
const contextLimit = 20000;

function clip(text, limit) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > limit ? value.slice(0, limit) : value;
}

export function meetingAskContext({transcript = [], notes = '', chat = []} = {}) {
  const lines = transcript
    .filter(entry => entry && entry.type !== 'caption-interim' && entry.text)
    .map(entry => (entry.name || 'Speaker') + ': ' + String(entry.text).trim());
  const messages = chat
    .filter(entry => entry && entry.text)
    .map(entry => (entry.name || 'Speaker') + ': ' + String(entry.text).trim());
  const parts = [];
  if (lines.length) parts.push('Transcript:\n' + lines.join('\n'));
  if (String(notes || '').trim()) parts.push('Notes:\n' + String(notes).trim());
  if (messages.length) parts.push('Chat:\n' + messages.join('\n'));
  const text = parts.join('\n\n');
  return text.length > contextLimit ? text.slice(text.length - contextLimit) : text;
}

export function meetingAskHistory(history) {
  if (history == null) return [];
  if (!Array.isArray(history) || history.length > historyLimit) {
    throw Object.assign(Error('Ask a shorter follow-up.'), {status: 400});
  }
  return history.map(entry => {
    if (!entry || !['user', 'assistant'].includes(entry.role) || typeof entry.content !== 'string') {
      throw Object.assign(Error('Ask a valid meeting question.'), {status: 400});
    }
    const content = clip(entry.content, 2000);
    if (!content) throw Object.assign(Error('Ask a valid meeting question.'), {status: 400});
    return {role: entry.role, content};
  });
}

export async function answerMeetingQuestion({
  apiKey,
  fetchImpl = fetch,
  model = 'gpt-4.1-mini',
  question,
  history,
  transcript,
  notes,
  chat
} = {}) {
  if (!apiKey) throw Object.assign(Error('Meeting questions are unavailable.'), {status: 503});
  const asked = clip(question, questionLimit);
  if (!asked || String(question || '').trim().length > questionLimit) {
    throw Object.assign(Error('Ask a question of up to 500 characters.'), {status: 400});
  }
  const context = meetingAskContext({transcript, notes, chat});
  if (!context) throw Object.assign(Error('Nothing has been said or written in this meeting yet.'), {status: 409});
  const prior = meetingAskHistory(history);
  const response = await fetchImpl('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json'},
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [
        {role: 'system', content: 'Answer only from this meeting transcript, notes, and chat. If the meeting does not contain the answer, say that it was not said in the meeting. Keep the answer short. Do not invent decisions, names, or action items.\n\n' + context},
        ...prior,
        {role: 'user', content: asked}
      ]
    }),
    signal: AbortSignal.timeout(25000)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = response.status === 401 || response.status === 403
      ? 'Meeting questions are unavailable.'
      : response.status === 429
        ? 'Meeting questions are busy. Try again in a moment.'
        : 'Could not answer that meeting question. Try again.';
    throw Object.assign(Error(message), {status: response.status === 429 ? 429 : 502});
  }
  const answer = clip(result.choices?.[0]?.message?.content, 2000);
  if (!answer) throw Object.assign(Error('Could not answer that meeting question. Try again.'), {status: 502});
  return answer;
}
