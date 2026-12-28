// Languages offered for voice typing (Chrome's speech engine).
export const LANGUAGES = {
  'en-US': 'English (United States)', 'en-GB': 'English (United Kingdom)', 'en-IN': 'English (India)',
  'en-AU': 'English (Australia)', 'en-CA': 'English (Canada)', 'en-NZ': 'English (New Zealand)', 'en-ZA': 'English (South Africa)',
  'hi-IN': 'हिन्दी', 'bn-IN': 'বাংলা (ভারত)', 'bn-BD': 'বাংলা (বাংলাদেশ)', 'gu-IN': 'ગુજરાતી', 'kn-IN': 'ಕನ್ನಡ', 'ml-IN': 'മലയാളം',
  'mr-IN': 'मराठी', 'pa-Guru-IN': 'ਪੰਜਾਬੀ', 'ta-IN': 'தமிழ்', 'te-IN': 'తెలుగు', 'ur-IN': 'اردو (بھارت)', 'ur-PK': 'اردو (پاکستان)',
  'ne-NP': 'नेपाली', 'si-LK': 'සිංහල', 'ar-SA': 'العربية (السعودية)', 'ar-EG': 'العربية (مصر)', 'ar-AE': 'العربية (الإمارات)',
  'fa-IR': 'فارسی', 'he-IL': 'עברית', 'tr-TR': 'Türkçe', 'es-ES': 'Español (España)', 'es-MX': 'Español (México)',
  'es-US': 'Español (Estados Unidos)', 'es-AR': 'Español (Argentina)', 'pt-BR': 'Português (Brasil)', 'pt-PT': 'Português (Portugal)',
  'fr-FR': 'Français (France)', 'fr-CA': 'Français (Canada)', 'de-DE': 'Deutsch', 'it-IT': 'Italiano', 'nl-NL': 'Nederlands',
  'pl-PL': 'Polski', 'cs-CZ': 'Čeština', 'sk-SK': 'Slovenčina', 'hu-HU': 'Magyar', 'ro-RO': 'Română', 'bg-BG': 'Български',
  'hr-HR': 'Hrvatski', 'sr-RS': 'Српски', 'sl-SI': 'Slovenščina', 'uk-UA': 'Українська', 'ru-RU': 'Русский', 'el-GR': 'Ελληνικά',
  'sv-SE': 'Svenska', 'nb-NO': 'Norsk bokmål', 'da-DK': 'Dansk', 'fi-FI': 'Suomi', 'et-EE': 'Eesti', 'lv-LV': 'Latviešu',
  'lt-LT': 'Lietuvių', 'ca-ES': 'Català', 'af-ZA': 'Afrikaans', 'sw-KE': 'Kiswahili', 'id-ID': 'Bahasa Indonesia',
  'ms-MY': 'Bahasa Melayu', 'fil-PH': 'Filipino', 'vi-VN': 'Tiếng Việt', 'th-TH': 'ไทย', 'ja-JP': '日本語', 'ko-KR': '한국어',
  'cmn-Hans-CN': '普通话 (中国大陆)', 'cmn-Hant-TW': '國語 (台灣)', 'yue-Hant-HK': '粵語 (香港)',
};

export function fillLanguages(select, settings, prefs) {
  const browser = settings.speechLang({ lang: '' });
  select.replaceChildren(
    new Option(`Same as browser: ${LANGUAGES[browser] ?? browser}`, ''),
    ...Object.entries(LANGUAGES).map(([tag, name]) => new Option(name, tag)),
  );
  select.value = prefs.lang;
}
