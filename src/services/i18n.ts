/** The languages of the app. English texts are the keys, so a missing translation shows in English. */
export type Lang = 'en' | 'ckb' | 'ar';
export const LANGS: Array<[Lang, string]> = [['en', 'English'], ['ckb', 'کوردی'], ['ar', 'العربية']];

type Words = Record<string, [ckb: string, ar: string]>;
const WORDS: Words = {
  // Maps
  Satellite: ['مانگی دەستکرد', 'القمر الصناعي'],
  Live: ['ڕاستەوخۆ', 'مباشر'],
  HD: ['وردبینی بەرز', 'عالي الدقة'],
  Radar: ['ڕادار', 'الرادار'],
  'Rain & Clouds': ['باران و هەور', 'المطر والغيوم'],
  Wind: ['با', 'الرياح'],
  'Wind Speed': ['خێرایی با', 'سرعة الرياح'],
  'Wind Gusts': ['ڕەشەبا', 'هبات الرياح'],
  Temperature: ['پلەی گەرما', 'درجة الحرارة'],
  Actual: ['ڕاستەقینە', 'الفعلية'],
  'Feels Like': ['هەستپێکراو', 'المحسوسة'],
  Humidity: ['شێ', 'الرطوبة'],
  Relative: ['ڕێژەیی', 'النسبية'],
  'Dew Point': ['خاڵی شەونم', 'نقطة الندى'],
  'Wet Bulb': ['گەرمای تەڕ', 'الحرارة الرطبة'],
  Pressure: ['پەستان', 'الضغط'],
  'LIVE MAPS': ['نەخشەی ڕاستەوخۆ', 'خرائط مباشرة'],
  'FORECAST MAPS': ['نەخشەی پێشبینی', 'خرائط التوقعات'],
  // Tools
  Search: ['گەڕان', 'بحث'],
  Settings: ['ڕێکخستنەکان', 'الإعدادات'],
  About: ['دەربارە', 'حول'],
  'Measure distance': ['پێوانی دووری', 'قياس المسافة'],
  'Measure area': ['پێوانی ڕووبەر', 'قياس المساحة'],
  'Show your location': ['شوێنی خۆت پیشان بدە', 'إظهار موقعك'],
  'Map overlays': ['چینەکانی نەخشە', 'طبقات الخريطة'],
  'Zoom in': ['نزیککردنەوە', 'تكبير'],
  'Zoom out': ['دوورخستنەوە', 'تصغير'],
  // Overlays
  'Map Overlays': ['چینەکانی نەخشە', 'طبقات الخريطة'],
  Rain: ['باران', 'المطر'],
  'Cloud Types, Fog, Dust': ['جۆری هەور، تەم، تۆز', 'أنواع الغيوم والضباب والغبار'],
  'Wind Animation': ['جووڵەی با', 'حركة الرياح'],
  'Pressure Lines': ['هێڵەکانی پەستان', 'خطوط الضغط'],
  'Active Fires': ['ئاگرە چالاکەکان', 'الحرائق النشطة'],
  'Tropical Systems': ['گەردەلوولەکان', 'الأعاصير المدارية'],
  Labels: ['ناوەکان', 'الأسماء'],
  'City Values': ['نرخی شارەکان', 'قيم المدن'],
  'Border Lines': ['سنوورەکان', 'خطوط الحدود'],
  'Kurdistan Border': ['سنووری کوردستان', 'حدود كردستان'],
  'Satellite Orbits': ['خولگەی مانگە دەستکردەکان', 'مدارات الأقمار الصناعية'],
  'Night Boundary': ['سنووری شەو', 'حد الليل'],
  'Coordinate Grid': ['تۆڕی هێڵەکان', 'شبكة الإحداثيات'],
  Crosshair: ['نیشانەی ناوەڕاست', 'علامة المركز'],
  // Settings
  Language: ['زمان', 'اللغة'],
  'Time zone': ['کاتی ناوچە', 'المنطقة الزمنية'],
  Local: ['ناوخۆیی', 'محلي'],
  'Time format': ['شێوازی کات', 'صيغة الوقت'],
  '24-hour': ['٢٤ کاتژمێر', '24 ساعة'],
  '12-hour': ['١٢ کاتژمێر', '12 ساعة'],
  'Animation speed': ['خێرایی جووڵە', 'سرعة الحركة'],
  Slow: ['هێواش', 'بطيء'],
  Medium: ['مامناوەند', 'متوسط'],
  Fast: ['خێرا', 'سريع'],
  'Satellite loop, hours': ['ماوەی فیلمی مانگی دەستکرد، کاتژمێر', 'مدة عرض القمر الصناعي بالساعات'],
  'Wind speed': ['خێرایی با', 'سرعة الرياح'],
  'Map shape': ['شێوەی نەخشە', 'شكل الخريطة'],
  Flat: ['تەخت', 'مسطح'],
  Globe: ['گۆی زەوی', 'كرة أرضية'],
  Panels: ['پەنجەرەکان', 'اللوحات'],
  'See-through': ['ڕوون', 'شفافة'],
  Solid: ['پڕ', 'معتمة'],
  // Search and places
  'Find a place or storm…': ['شوێنێک یان گەردەلوولێک بدۆزەرەوە…', 'ابحث عن مكان أو عاصفة…'],
  'Searching…': ['دەگەڕێت…', 'جارٍ البحث…'],
  'Nothing found. Check the spelling.': ['هیچ نەدۆزرایەوە. ڕێنووسەکە بپشکنە.', 'لا توجد نتائج. تحقق من الكتابة.'],
  'Search is not answering. Try again.': ['گەڕان وەڵام ناداتەوە. دووبارە هەوڵ بدەوە.', 'البحث لا يستجيب. حاول مرة أخرى.'],
  Today: ['ئەمڕۆ', 'اليوم'],
  Close: ['داخستن', 'إغلاق'],
  'Loading…': ['بارکردن…', 'جارٍ التحميل…'],
  'Air quality': ['کوالێتیی هەوا', 'جودة الهواء'],
  Good: ['باش', 'جيدة'],
  Moderate: ['مامناوەند', 'متوسطة'],
  'Poor for sensitive people': ['خراپ بۆ کەسانی هەستیار', 'سيئة للفئات الحساسة'],
  Unhealthy: ['ناتەندروست', 'غير صحية'],
  'Very unhealthy': ['زۆر ناتەندروست', 'غير صحية جدًا'],
  Hazardous: ['مەترسیدار', 'خطرة'],
  'Dust possible': ['ئەگەری تۆز هەیە', 'غبار محتمل'],
  'Dust and air quality are rough model estimates.': ['تۆز و کوالێتیی هەوا خەمڵاندنی نزیکەیی مۆدێلن.', 'الغبار وجودة الهواء تقديرات تقريبية من نموذج.'],
  'The forecast is not answering. Try again soon.': ['پێشبینی وەڵام ناداتەوە. دواتر هەوڵ بدەوە.', 'التوقعات لا تستجيب. حاول لاحقًا.'],
  'Your location': ['شوێنی تۆ', 'موقعك'],
  humidity: ['شێ', 'الرطوبة'],
  Clear: ['ساماڵ', 'صافٍ'],
  'Partly cloudy': ['نیمچە هەور', 'غائم جزئيًا'],
  Cloudy: ['هەور', 'غائم'],
  Fog: ['تەم', 'ضباب'],
  Drizzle: ['نمەباران', 'رذاذ'],
  Snow: ['بەفر', 'ثلج'],
  'Snow on the Ground': ['بەفری سەر زەوی', 'الثلج على الأرض'],
  'Snow on the ground': ['بەفر لەسەر زەوی', 'ثلج على الأرض'],
  'Snow on the ground, seen by daylight': ['بەفری سەر زەوی، لە ڕووناکی ڕۆژدا بینراوە', 'ثلج على الأرض، رُصد في ضوء النهار'],
  Showers: ['ڕێژنە', 'زخات مطر'],
  'Snow showers': ['ڕێژنەی بەفر', 'زخات ثلج'],
  Thunderstorm: ['هەورەتریشقە', 'عاصفة رعدية'],
  // Clock, legend, measuring
  Time: ['کات', 'الوقت'],
  Play: ['لێدان', 'تشغيل'],
  Pause: ['وەستان', 'إيقاف'],
  'Go to now': ['بڕۆ بۆ ئێستا', 'الانتقال إلى الآن'],
  'Past: satellites and model': ['ڕابردوو: مانگی دەستکرد و مۆدێل', 'الماضي: أقمار صناعية ونموذج'],
  Forecast: ['پێشبینی', 'توقعات'],
  'Add another point': ['خاڵێکی تر دابنێ', 'أضف نقطة أخرى'],
  'Click the map to add points': ['کرتە لە نەخشەکە بکە بۆ دانانی خاڵ', 'انقر على الخريطة لإضافة نقاط'],
  Cancel: ['هەڵوەشاندنەوە', 'إلغاء'],
  Undo: ['گەڕانەوە', 'تراجع'],
  Done: ['تەواو', 'تم'],
  // Storms
  'Tropical depression': ['نزمە پەستانی خولگەیی', 'منخفض مداري'],
  'Tropical storm': ['زریانی خولگەیی', 'عاصفة مدارية'],
  'Category 1 hurricane': ['گەردەلوولی پلە ١', 'إعصار من الفئة 1'],
  'Category 2 hurricane': ['گەردەلوولی پلە ٢', 'إعصار من الفئة 2'],
  'Category 3 hurricane': ['گەردەلوولی پلە ٣', 'إعصار من الفئة 3'],
  'Category 4 hurricane': ['گەردەلوولی پلە ٤', 'إعصار من الفئة 4'],
  'Category 5 hurricane': ['گەردەلوولی پلە ٥', 'إعصار من الفئة 5'],
  'Strongest wind': ['بەهێزترین با', 'أقوى رياح'],
  Gusts: ['ڕەشەبا', 'الهبات'],
  Moving: ['جووڵە', 'الحركة'],
  Peak: ['لوتکە', 'الذروة'],
  'Last advisory': ['دوایین ڕاگەیاندن', 'آخر نشرة'],
  'No tropical storm anywhere now': ['ئێستا هیچ گەردەلوولێک نییە', 'لا توجد أعاصير الآن'],
  // Saved places and alerts
  'Saved places': ['شوێنە پاشەکەوتکراوەکان', 'الأماكن المحفوظة'],
  'Saved Places': ['شوێنە پاشەکەوتکراوەکان', 'الأماكن المحفوظة'],
  'Save this place': ['ئەم شوێنە پاشەکەوت بکە', 'احفظ هذا المكان'],
  'Remove from saved places': ['لە شوێنە پاشەکەوتکراوەکان لایببە', 'إزالة من الأماكن المحفوظة'],
  Remove: ['لابردن', 'إزالة'],
  'No saved places yet. Tap a city or search for one, then tap the star on its card.': ['هێشتا هیچ شوێنێک پاشەکەوت نەکراوە. کرتە لە شارێک بکە یان بیدۆزەرەوە، پاشان کرتە لە ئەستێرەی کارتەکەی بکە.', 'لا أماكن محفوظة بعد. انقر على مدينة أو ابحث عنها، ثم انقر على النجمة في بطاقتها.'],
  'There is room for 20 saved places': ['جێگەی ٢٠ شوێن هەیە', 'يمكن حفظ 20 مكانًا'],
  'Rain and storm alerts': ['ئاگادارکردنەوەی باران و زریان', 'تنبيهات المطر والعواصف'],
  'Works while OpenEarth is open, also in another tab. It is a forecast, not an official warning.': ['کاتێک کار دەکات کە OpenEarth کراوە بێت، لە تابێکی تریشدا. پێشبینییە، نەک ئاگاداریی فەرمی.', 'تعمل ما دام OpenEarth مفتوحًا، ولو في تبويب آخر. هذه توقعات وليست تحذيرًا رسميًا.'],
  'Alerts will show on this page only: the browser does not allow notifications': ['ئاگادارکردنەوەکان تەنیا لەم پەڕەیەدا دەردەکەون: وێبگەڕەکە ڕێگە بە ئاگادارکردنەوە نادات', 'ستظهر التنبيهات في هذه الصفحة فقط: المتصفح لا يسمح بالإشعارات'],
  '{storm} may pass about {amount} away, around {when}': ['{storm} لەوانەیە نزیکەی {amount} دوور تێپەڕێت، {when}', 'قد يمر {storm} على بعد نحو {amount}، {when}'],
  'Thunderstorm possible, {when}': ['ئەگەری هەورەتریشقە، {when}', 'عاصفة رعدية محتملة، {when}'],
  'Heavy rain from {when}, about {amount} in a day': ['بارانی بەهێز لە {when}، نزیکەی {amount} لە ڕۆژێکدا', 'مطر غزير من {when}، نحو {amount} في يوم'],
  'Heavy snow from {when}, about {amount} in a day': ['بەفری زۆر لە {when}، نزیکەی {amount} لە ڕۆژێکدا', 'ثلج كثيف من {when}، نحو {amount} في يوم'],
  'Strong wind from {when}, gusts up to {amount}': ['بای بەهێز لە {when}، تا {amount}', 'رياح قوية من {when}، هبات حتى {amount}'],
  'Rain now': ['ئێستا باران دەبارێت', 'مطر الآن'],
  'Rain from {when}': ['باران لە {when}', 'مطر من {when}'],
  'Snowfall now': ['ئێستا بەفر دەبارێت', 'ثلج يتساقط الآن'],
  'Snowfall from {when}': ['بەفربارین لە {when}', 'تساقط ثلج من {when}'],
  // Satellites
  'Clouds over Europe and Africa': ['هەورەکانی ئەوروپا و ئەفریقا', 'الغيوم فوق أوروبا وأفريقيا'],
  'Cloud heights and rain over Europe and Africa': ['بەرزیی هەور و باران لە ئەوروپا و ئەفریقا', 'ارتفاع الغيوم والمطر فوق أوروبا وأفريقيا'],
  'Clouds and rain over the Middle East and Indian Ocean': ['هەور و باران لە ڕۆژهەڵاتی ناوەڕاست و زەریای هیندی', 'الغيوم والمطر فوق الشرق الأوسط والمحيط الهندي'],
  'Clouds over East Asia and Australia': ['هەورەکانی ڕۆژهەڵاتی ئاسیا و ئوسترالیا', 'الغيوم فوق شرق آسيا وأستراليا'],
  'Clouds over the Americas': ['هەورەکانی ئەمریکا', 'الغيوم فوق الأمريكتين'],
  'Clouds over the Pacific': ['هەورەکانی زەریای هێمن', 'الغيوم فوق المحيط الهادئ'],
  'HD photos': ['وێنەکانی وردبینی بەرز', 'صور عالية الدقة'],
  'Rain in past hours': ['بارانی کاتژمێرەکانی ڕابردوو', 'المطر في الساعات الماضية'],
  'Space station with a crew on board': ['وێستگەی ئاسمانی، کەسانی تێدا دەژین', 'محطة فضاء على متنها طاقم'],
  'Watch live': ['ڕاستەوخۆ ببینە', 'شاهد مباشرة'],
  'Find the space station': ['وێستگەی ئاسمانی بدۆزەرەوە', 'اعثر على محطة الفضاء'],
  'Live from the space station': ['ڕاستەوخۆ لە وێستگەی ئاسمانی', 'مباشر من محطة الفضاء'],
  'All NASA streams': ['هەموو پەخشەکانی ناسا', 'كل بثوث ناسا'],
  Camera: ['کامێرا', 'الكاميرا'],
  Earth: ['زەوی', 'الأرض'],
  Inside: ['ناوەوە', 'الداخل'],
  'Dark or blue picture: the station is on the night side or has no signal.': ['وێنەی تاریک یان شین: وێستگەکە لە لای شەوە یان سیگناڵی نییە.', 'صورة داكنة أو زرقاء: المحطة في جهة الليل أو بلا إشارة.'],
  'This stream has ended. NASA may have a new one.': ['ئەم پەخشە کۆتایی هات. لەوانەیە ناسا پەخشێکی نوێی هەبێت.', 'انتهى هذا البث. قد يكون لدى ناسا بث جديد.'],
  Height: ['بەرزی', 'الارتفاع'],
  Speed: ['خێرایی', 'السرعة'],
  'Stays near one place; the line is its last 24 hours': ['لە نزیک یەک شوێن دەمێنێتەوە؛ هێڵەکە ٢٤ کاتژمێری ڕابردوویەتی', 'يبقى قرب مكان واحد؛ والخط هو مساره في آخر 24 ساعة'],
  'One round takes': ['یەک خول دەخایەنێت', 'مدة الدورة الواحدة'],
  'The satellite positions are not available': ['شوێنی مانگە دەستکردەکان بەردەست نییە', 'مواقع الأقمار الصناعية غير متاحة'],
  // Messages on the map
  'Checking…': ['دەپشکنرێت…', 'جارٍ التحقق…'],
  Dust: ['تۆز', 'غبار'],
  Cloud: ['هەور', 'غيوم'],
  'Fog possible': ['ئەگەری تەم هەیە', 'ضباب محتمل'],
  airport: ['فڕۆکەخانە', 'مطار'],
  'No information here': ['لێرە زانیاری نییە', 'لا توجد معلومات هنا'],
  satellite: ['مانگی دەستکرد', 'قمر صناعي'],
  model: ['مۆدێل', 'نموذج'],
  'satellite and model': ['مانگی دەستکرد و مۆدێل', 'قمر صناعي ونموذج'],
  'ground radar': ['ڕاداری زەوی', 'رادار أرضي'],
  'NASA satellites': ['مانگە دەستکردەکانی ناسا', 'أقمار ناسا الصناعية'],
  'satellite and model, no usable radar here': ['مانگی دەستکرد و مۆدێل، لێرە ڕاداری بەکەڵک نییە', 'قمر صناعي ونموذج، لا رادار صالح هنا'],
  'Storm / very tall cloud': ['زریان / هەوری زۆر بەرز', 'عاصفة / سحابة شاهقة'],
  'High cloud (ice)': ['هەوری بەرز (سەهۆڵ)', 'سحب عالية (جليد)'],
  'Mid-level cloud': ['هەوری مامناوەند', 'سحب متوسطة'],
  'Low cloud': ['هەوری نزم', 'سحب منخفضة'],
  'Fog / very low cloud': ['تەم / هەوری زۆر نزم', 'ضباب / سحب منخفضة جدًا'],
  'Dust / haze': ['تۆز / خۆڵبارین', 'غبار / عجاج'],
  'top about': ['بەرزی نزیکەی', 'القمة نحو'],
  'The forecast service is not answering': ['خزمەتگوزاریی پێشبینی وەڵام ناداتەوە', 'خدمة التوقعات لا تستجيب'],
  'The satellite service is not answering': ['خزمەتگوزاریی مانگی دەستکرد وەڵام ناداتەوە', 'خدمة الأقمار الصناعية لا تستجيب'],
  'No forecast numbers for this hour': ['بۆ ئەم کاتژمێرە ژمارەی پێشبینی نییە', 'لا توجد أرقام توقعات لهذه الساعة'],
  'This browser cannot share a location': ['ئەم وێبگەڕە ناتوانێت شوێن هاوبەش بکات', 'هذا المتصفح لا يستطيع مشاركة الموقع'],
  'Location was not shared': ['شوێن هاوبەش نەکرا', 'لم تتم مشاركة الموقع'],
  'The map could not start': ['نەخشەکە دەستی پێ نەکرد', 'تعذر بدء الخريطة'],
  'About OpenEarth': ['دەربارەی OpenEarth', 'حول OpenEarth']
};

let lang: Lang = 'en';
/** Set by the page before anything draws, from the visitor's settings. */
export function setLang(next: Lang): void {
  lang = next;
}
export const t = (text: string): string => (lang === 'en' ? text : (WORDS[text]?.[lang === 'ckb' ? 0 : 1] ?? text));
export const isRtl = (of: Lang): boolean => of !== 'en';
export const direction = (): 'rtl' | 'ltr' => (isRtl(lang) ? 'rtl' : 'ltr');

const MONTHS = [
  'کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەممووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'
];
const DAYS = ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'];
// Browsers do not know Kurdish dates. Iraq's Arabic month names are the ones used in the region.
const LOCALE = { en: 'en-GB', ckb: 'en-GB', ar: 'ar-IQ-u-nu-latn' };
const zoned = (date: Date, zone: string | undefined) => {
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleString('en-US', { ...options, timeZone: zone });
  return { month: Number(part({ month: 'numeric' })) - 1, day: Number(part({ day: 'numeric' })), week: part({ weekday: 'short' }) };
};
export function monthText(date: Date, zone?: string): string {
  return lang === 'ckb' ? MONTHS[zoned(date, zone).month] : date.toLocaleDateString(LOCALE[lang], { month: lang === 'en' ? 'short' : 'long', timeZone: zone });
}
export const dayMonthText = (date: Date, zone?: string): string => `${zoned(date, zone).day} ${monthText(date, zone)}`;
export function weekdayText(date: Date, zone?: string): string {
  if (lang !== 'ckb') return date.toLocaleDateString(LOCALE[lang], { weekday: lang === 'en' ? 'short' : 'long', timeZone: zone });
  return DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(zoned(date, zone).week)];
}
