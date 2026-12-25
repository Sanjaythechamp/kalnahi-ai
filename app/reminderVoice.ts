import type { ReminderStyle } from '../lib/core';

const styles = {
  Mom: { en: 'Beta, your reminder is here.', hi: 'बेटा, तुम्हारा रिमाइंडर है।', pitch: 1.04, rate: 0.92 },
  Girlfriend: { en: 'Hey love, a little reminder.', hi: 'सुनो जान, एक रिमाइंडर है।', pitch: 1.08, rate: 0.97 },
  Friend: { en: 'Hey buddy, quick reminder.', hi: 'अरे यार, एक रिमाइंडर है।', pitch: 1, rate: 1.04 },
  Father: { en: 'Beta, a quick reminder for you.', hi: 'बेटा, एक बात याद दिलानी थी।', pitch: 0.89, rate: 0.94 },
};

export function speakReminder(style: ReminderStyle, language: string, failed: () => void) {
  if (!('speechSynthesis' in window) || !('SpeechSynthesisUtterance' in window)) return failed();
  const profile = styles[style];
  const english = language === 'English';
  const speech = new SpeechSynthesisUtterance(english
    ? profile.en + ' Open Kal Nahi to review your follow-ups.'
    : profile.hi + ' अपने काम देखने के लिए कल नहीं खोलो।');
  speech.lang = english ? 'en-IN' : 'hi-IN';
  speech.pitch = profile.pitch;
  speech.rate = profile.rate;
  speech.onerror = (event) => {
    if (event.error !== 'interrupted' && event.error !== 'canceled') failed();
  };
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(speech);
}
