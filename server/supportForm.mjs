const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOPICS = new Set([
  'general',
  'program',
  'event',
  'order',
  'coaching',
  'partnership',
  'sponsorship',
  'media',
]);

const field = (value, maxLength) =>
  typeof value === 'string' ? value.replace(/\0/g, '').trim().slice(0, maxLength) : '';

export function prepareSupportForm(input, now = new Date()) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const type = field(input.form_type, 30);
  const newsletter = type === 'newsletter' || (type === 'website' && input.source === 'newsletter');
  const contact = type === 'contact' || (type === 'website' && TOPICS.has(input.inquiryType));
  if (!newsletter && !contact) return null;
  const email = field(input.email, 200).toLowerCase();
  if (!EMAIL.test(email)) return null;
  if ((newsletter || type === 'contact') && input.consent !== true && input.consent !== 'true')
    return null;

  const topic = newsletter ? 'general' : field(input.inquiryType, 30);
  if (!TOPICS.has(topic)) return null;
  const name = newsletter ? 'Newsletter subscriber' : field(input.fullName, 160);
  const message = newsletter ? 'Website newsletter subscription' : field(input.message, 5000);
  if (!name || !message) return null;

  const formType = newsletter ? 'newsletter' : 'contact';
  const language = input.language === 'ar' ? 'ar' : 'en';
  const submittedAt = now.toISOString();
  const subject = newsletter ? 'LHA newsletter subscription' : `LHA contact: ${topic}`;
  const fields = {
    fullName: name,
    inquiryType: topic,
    language,
    message,
    submittedAt,
    ...(newsletter
      ? { source: 'newsletter', consent: 'true' }
      : {
          subject: field(input.subject, 180),
          phone: field(input.phone, 60),
          country: field(input.country, 100),
          city: field(input.city, 100),
          program: topic === 'program' ? field(input.program, 100) : '',
          event: topic === 'event' ? field(input.event, 100) : '',
          orderNumber: topic === 'order' ? field(input.orderNumber, 80) : '',
        }),
  };
  return {
    formspree: {
      ...fields,
      form_type: formType,
      _subject: subject,
      _template: 'table',
      _replyto: email,
      name,
      email,
    },
    centerVision: {
      ...fields,
      email,
    },
  };
}
