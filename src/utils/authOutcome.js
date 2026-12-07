const unavailableCodes = new Set([
  'account_service_unavailable',
  'auth_unavailable',
  'request_timeout',
  'unexpected_failure',
]);
const unavailableNames = new Set(['AuthRetryableFetchError', 'AuthUnknownError', 'AbortError', 'TimeoutError']);
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const userAcknowledged = (value) => record(value) && typeof value.id === 'string' && value.id.trim().length > 0;

export const accountUnavailable = () => Object.assign(
  new Error('The account service did not confirm the request.'),
  { code: 'account_service_unavailable' },
);

export function isAuthUnavailable(error) {
  const status = Number(error?.status);
  return status === 0 || status === 408 || status >= 500 ||
    unavailableCodes.has(error?.code) || unavailableNames.has(error?.name) ||
    (error?.name === 'TypeError' && /fetch|network|connection/i.test(error?.message || ''));
}

export function requireAuthAcknowledgement(operation, result, { local = false } = {}) {
  if (result?.error) throw result.error;
  const data = result?.data;
  const user = data?.user;
  const session = data?.session;
  const validUser = userAcknowledged(user);
  const validSession = validUser && session?.user?.id === user.id;
  const validEnvelope = record(result) && result.error === null && record(data);
  const accepted = validEnvelope && (
    operation === 'reset' ? !local && Object.keys(data).length === 0 :
    operation === 'resend' ? !local && user === null && session === null :
    operation === 'signup' ? validUser && (!local || validSession) &&
      (session === null || validSession) :
    operation === 'reset-password' ? validUser : validSession
  );
  if (!accepted) throw accountUnavailable();
  return data;
}

export function authLinkOutcome(result, { confirmation = false, recovery = false } = {}) {
  if (isAuthUnavailable(result?.error)) return 'unavailable';
  if (!result?.handled) return recovery ? 'invalid' : confirmation ? 'unconfirmed' : 'none';
  if (result.error) return 'invalid';
  const user = result.data?.user;
  const session = result.data?.session;
  if (recovery) return userAcknowledged(user) && session?.user?.id === user.id ? 'recovery' : 'invalid';
  if (confirmation) {
    return userAcknowledged(user) && typeof user.email_confirmed_at === 'string' && user.email_confirmed_at
      ? 'verified' : 'unconfirmed';
  }
  return 'none';
}
