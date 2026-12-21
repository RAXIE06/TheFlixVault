export type AppLanguage = 'en' | 'hinglish' | 'ta' | 'te' | 'kn' | 'ml';

export interface LanguageOption {
  code: AppLanguage;
  label: string;
  shortLabel: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', label: 'English', shortLabel: 'EN' },
  { code: 'hinglish', label: 'Hinglish', shortLabel: 'HING' },
  { code: 'ta', label: 'தமிழ் (Tamil)', shortLabel: 'தமிழ்' },
  { code: 'te', label: 'తెలుగు (Telugu)', shortLabel: 'తెలుగు' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)', shortLabel: 'ಕನ್ನಡ' },
  { code: 'ml', label: 'മലയാളം (Malayalam)', shortLabel: 'മലയാളം' },
];

export const LANGUAGE_STORAGE_KEY = 'flixvault_language';

export interface TranslationSchema {
  myOrders: string;
  support: string;
  admin: string;
  buyNow: string;
  details: string;
  checkoutBadge: string;
  payAndVerify: string;
  purchaseComplete: string;
  howToBuy: string;
  supportTeam: string;
  guideTitle: string;
  step1Title: string;
  step1Desc: string;
  step2Title: string;
  step2Desc: string;
  step3Title: string;
  step3Desc: string;
  instantLinkBadge: string;
  oneTimeRuleBadge: string;
  selectQrOption: string;
  anyUpiHint: string;
  scanWithAnyUpi: string;
  fixedAmountToPay: string;
  upiVpaLabel: string;
  downloadQr: string;
  qrDownloadedHint: string;
  qrDownloadErrorHint: string;
  enterUtrLabel: string;
  oneTimeUse: string;
  utrPlaceholder: string;
  verifyAndGetLink: string;
  verifyingUtr: string;
  utrFooterNote: string;
  invalidUtrError: string;
  utrNotFoundError: string;
  verifiedSuccessMsg: string;
  joinTelegramChannel: string;
  oneTimeLinkWarning: string;
  myOrdersTitle: string;
  myOrdersSubtitle: string;
  noOrdersYet: string;
  browseMovies: string;
  joinChannel: string;
  statusVerified: string;
  statusPending: string;
  statusExpired: string;
  statusEnterUtr: string;
}

export const TRANSLATIONS: Record<AppLanguage, TranslationSchema> = {
  en: {
    myOrders: 'My Orders',
    support: 'Support',
    admin: 'Admin',
    buyNow: 'Buy Now',
    details: 'Details',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'Pay & Verify UTR',
    purchaseComplete: 'Purchase Complete',
    howToBuy: 'How to Buy?',
    supportTeam: 'Support Team',
    guideTitle: 'How You Get Movie Access',
    step1Title: 'Scan QR & Pay',
    step1Desc: 'Pay exact amount using any UPI app',
    step2Title: 'Copy 12-Digit UTR',
    step2Desc: 'Copy UTR / Ref No. from payment receipt',
    step3Title: 'Join Channel',
    step3Desc: 'Verify UTR to unlock your Telegram link',
    instantLinkBadge: '✓ Instant One-Time Link',
    oneTimeRuleBadge: '1 UTR = 1 Order',
    selectQrOption: 'Select QR Option',
    anyUpiHint: 'Pay using any UPI app',
    scanWithAnyUpi: 'Scan with GPay, PhonePe, Paytm, BHIM or any UPI App',
    fixedAmountToPay: 'Fixed Amount to Pay',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'Download QR Code',
    qrDownloadedHint: '✅ QR downloaded! Open your UPI app and scan from gallery.',
    qrDownloadErrorHint: 'Could not download QR. You can also take a screenshot to pay.',
    enterUtrLabel: 'Enter 12-Digit UPI UTR Number',
    oneTimeUse: 'One-Time Use',
    utrPlaceholder: 'e.g. 412345678901',
    verifyAndGetLink: 'Verify UTR & Get Telegram Link',
    verifyingUtr: 'Verifying UTR...',
    utrFooterNote: 'Enter your 12-digit UTR after payment to get your Telegram channel link. Each UTR works only once.',
    invalidUtrError: 'Please enter a valid 12-digit UPI UTR number.',
    utrNotFoundError: 'UTR did not match. Complete payment and enter a valid 12-digit UTR again.',
    verifiedSuccessMsg: 'Payment verified! Your Telegram channel link is ready.',
    joinTelegramChannel: 'Join Telegram Channel',
    oneTimeLinkWarning: '⚠️ One-time link — Do not share. Also saved in My Orders.',
    myOrdersTitle: 'My Orders',
    myOrdersSubtitle: 'All your purchased movies are saved here for future access.',
    noOrdersYet: 'No Orders Yet',
    browseMovies: 'Browse Movies',
    joinChannel: 'Join Channel',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
  hinglish: {
    myOrders: 'My Orders',
    support: 'Support',
    admin: 'Admin',
    buyNow: 'Buy Now',
    details: 'Details',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'Pay & Verify UTR',
    purchaseComplete: 'Purchase Complete',
    howToBuy: 'Buy Kaise Karein?',
    supportTeam: 'Support Team',
    guideTitle: 'Movie Access Kaise Milega?',
    step1Title: 'QR Scan & Pay',
    step1Desc: 'Kisi bhi UPI app se exact amount pay karein',
    step2Title: 'UTR Copy Karein',
    step2Desc: 'Payment receipt se 12-digit UTR lein',
    step3Title: 'Join Channel',
    step3Desc: 'UTR verify karke turant link paayein',
    instantLinkBadge: '✓ Instant One-Time Link',
    oneTimeRuleBadge: '1 UTR = 1 Order',
    selectQrOption: 'Select QR Option',
    anyUpiHint: 'Kisi bhi UPI app se pay karein',
    scanWithAnyUpi: 'Scan with GPay, PhonePe, Paytm, BHIM or any UPI App',
    fixedAmountToPay: 'Fixed Amount to Pay',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'Download QR Code',
    qrDownloadedHint: '✅ QR code download ho gaya! Ab UPI app se gallery mein jaake scan karo.',
    qrDownloadErrorHint: 'QR download nahi ho paya. Screenshot lekar bhi use kar sakte hain.',
    enterUtrLabel: 'Enter 12-Digit UPI UTR Number',
    oneTimeUse: 'One-Time Use',
    utrPlaceholder: 'e.g. 412345678901',
    verifyAndGetLink: 'Verify UTR & Get Telegram Link',
    verifyingUtr: 'Verifying UTR...',
    utrFooterNote: 'Payment ke baad 12-digit UTR enter karke turant Telegram channel link paayein. Ek UTR sirf ek baar use ho sakta hai.',
    invalidUtrError: 'Kripya sahi 12-digit UPI UTR number enter karein.',
    utrNotFoundError: 'UTR match nahi hua. Payment complete karke sahi 12-digit UTR dubara enter karein.',
    verifiedSuccessMsg: 'Payment verify ho gaya! Aapka Telegram channel link taiyar hai.',
    joinTelegramChannel: 'Join Telegram Channel',
    oneTimeLinkWarning: '⚠️ One-time link — Share na karein. My Orders mein bhi save ho gaya hai.',
    myOrdersTitle: 'My Orders',
    myOrdersSubtitle: 'Aapke sabhi orders yahin save rehte hain taaki link dubara khol sakein.',
    noOrdersYet: 'Abhi Koi Order Nahi Hai',
    browseMovies: 'Movies Dekhein',
    joinChannel: 'Join Channel',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
  ta: {
    myOrders: 'என் ஆர்டர்கள்',
    support: 'உதவி',
    admin: 'Admin',
    buyNow: 'இப்போது வாங்க',
    details: 'விவரங்கள்',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'பணம் செலுத்தி UTR சரிபார்க்கவும்',
    purchaseComplete: 'வாங்குதல் முடிந்தது',
    howToBuy: 'எப்படி வாங்குவது?',
    supportTeam: 'உதவி குழு',
    guideTitle: 'படத்தின் இணைப்பை எப்படி பெறுவது?',
    step1Title: 'QR Scan & Pay',
    step1Desc: 'எந்த UPI செயலியிலும் சரியான தொகையை செலுத்தவும்',
    step2Title: '12-இலக்க UTR நகலெடு',
    step2Desc: 'ரசீதிலிருந்து 12-இலக்க UTR எண்ணை எடுக்கவும்',
    step3Title: 'சேனலில் இணையவும்',
    step3Desc: 'UTR சரிபார்த்து உடனே Telegram இணைப்பை பெறுங்கள்',
    instantLinkBadge: '✓ உடனடி ஒருமுறை இணைப்பு',
    oneTimeRuleBadge: '1 UTR = 1 ஆர்டர்',
    selectQrOption: 'QR தேர்ந்தெடுக்கவும்',
    anyUpiHint: 'எந்த UPI செயலியிலும் செலுத்தலாம்',
    scanWithAnyUpi: 'GPay, PhonePe, Paytm, BHIM அல்லது எந்த UPI செயலியிலும் ஸ்கேன் செய்யவும்',
    fixedAmountToPay: 'செலுத்த வேண்டிய தொகை',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'QR குறியீட்டை பதிவிறக்கவும்',
    qrDownloadedHint: '✅ QR பதிவிறக்கப்பட்டது! உங்கள் UPI செயலியில் கேலரியில் இருந்து ஸ்கேன் செய்யவும்.',
    qrDownloadErrorHint: 'QR பதிவிறக்க முடியவில்லை. ஸ்கிரீன்ஷாட் எடுத்து பயன்படுத்தலாம்.',
    enterUtrLabel: '12-இலக்க UPI UTR எண்ணை உள்ளிடவும்',
    oneTimeUse: 'ஒருமுறை மட்டுமே',
    utrPlaceholder: 'எ.கா. 412345678901',
    verifyAndGetLink: 'UTR சரிபார்த்து Telegram இணைப்பை பெறுக',
    verifyingUtr: 'UTR சரிபார்க்கப்படுகிறது...',
    utrFooterNote: 'பணம் செலுத்திய பின் 12-இலக்க UTR உள்ளிட்டு Telegram இணைப்பை பெறுங்கள். ஒரு UTR ஒரு ஆர்டருக்கு மட்டுமே.',
    invalidUtrError: 'சரியான 12-இலக்க UPI UTR எண்ணை உள்ளிடவும்.',
    utrNotFoundError: 'UTR பொருந்தவில்லை. பணம் செலுத்திய பின் சரியான 12-இலக்க UTR மீண்டும் உள்ளிடவும்.',
    verifiedSuccessMsg: 'பணம் உறுதி செய்யப்பட்டது! உங்கள் Telegram இணைப்பு தயார்.',
    joinTelegramChannel: 'Telegram சேனலில் இணையவும்',
    oneTimeLinkWarning: '⚠️ ஒருமுறை மட்டுமே பயன்படுத்தக்கூடிய இணைப்பு — பகிர வேண்டாம்.',
    myOrdersTitle: 'என் ஆர்டர்கள்',
    myOrdersSubtitle: 'நீங்கள் வாங்கிய படங்கள் மற்றும் இணைப்புகள் இங்கே சேமிக்கப்படும்.',
    noOrdersYet: 'இன்னும் ஆர்டர்கள் இல்லை',
    browseMovies: 'படங்களை பார்க்கவும்',
    joinChannel: 'சேனலில் இணைக',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
  te: {
    myOrders: 'నా ఆర్డర్లు',
    support: 'సపోర్ట్',
    admin: 'Admin',
    buyNow: 'ఇప్పుడే కొనండి',
    details: 'వివరాలు',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'చెల్లించి UTR ధృవీకరించండి',
    purchaseComplete: 'కొనుగోలు పూర్తయింది',
    howToBuy: 'ఎలా కొనాలి?',
    supportTeam: 'సపోర్ట్ టీమ్',
    guideTitle: 'సినిమా లింక్ ఎలా పొందాలి?',
    step1Title: 'QR Scan & Pay',
    step1Desc: 'ఏ UPI యాప్ ద్వారా అయినా ఖచ్చితమైన మొత్తం చెల్లించండి',
    step2Title: '12-అంకెల UTR కాపీ',
    step2Desc: 'రసీదు నుండి 12-అంకెల UTR నంబర్ తీసుకోండి',
    step3Title: 'ఛానెల్‌లో చేరండి',
    step3Desc: 'UTR ధృవీకరించి వెంటనే Telegram లింక్ పొందండి',
    instantLinkBadge: '✓ తక్షణ వన్-టైమ్ లింక్',
    oneTimeRuleBadge: '1 UTR = 1 ఆర్డర్',
    selectQrOption: 'QR ఎంచుకోండి',
    anyUpiHint: 'ఏ UPI యాప్ తోనైనా చెల్లించండి',
    scanWithAnyUpi: 'GPay, PhonePe, Paytm, BHIM లేదా ఏదైనా UPI యాప్‌తో స్కాన్ చేయండి',
    fixedAmountToPay: 'చెల్లించాల్సిన మొత్తం',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'QR కోడ్ డౌన్‌లోడ్ చేయండి',
    qrDownloadedHint: '✅ QR డౌన్‌లోడ్ అయింది! UPI యాప్‌లో గ్యాలరీ నుండి స్కాన్ చేయండి.',
    qrDownloadErrorHint: 'QR డౌన్‌లోడ్ కాలేదు. స్క్రీన్‌షాట్ తీసుకుని కూడా చెల్లించవచ్చు.',
    enterUtrLabel: '12-అంకెల UPI UTR నంబర్ నమోదు చేయండి',
    oneTimeUse: 'ఒకసారి మాత్రమే',
    utrPlaceholder: 'ఉదా. 412345678901',
    verifyAndGetLink: 'UTR ధృవీకరించి Telegram లింక్ పొందండి',
    verifyingUtr: 'UTR ధృవీకరిస్తోంది...',
    utrFooterNote: 'చెల్లింపు తర్వాత 12-అంకెల UTR నమోదు చేసి Telegram లింక్ పొందండి. ఒక UTR ఒక్కసారి మాత్రమే చెల్లుతుంది.',
    invalidUtrError: 'దయచేసి సరైన 12-అంకెల UPI UTR నంబర్ నమోదు చేయండి.',
    utrNotFoundError: 'UTR సరిపోలలేదు. చెల్లింపు పూర్తి చేసి సరైన 12-అంకెల UTR మళ్లీ నమోదు చేయండి.',
    verifiedSuccessMsg: 'చెల్లింపు ధృవీకరించబడింది! మీ Telegram లింక్ సిద్ధంగా ఉంది.',
    joinTelegramChannel: 'Telegram ఛానెల్‌లో చేరండి',
    oneTimeLinkWarning: '⚠️ వన్-టైమ్ లింక్ — షేర్ చేయవద్దు. My Orders లో కూడా సేవ్ అయింది.',
    myOrdersTitle: 'నా ఆర్డర్లు',
    myOrdersSubtitle: 'మీరు కొనుగోలు చేసిన సినిమా లింకులు ఇక్కడ సేవ్ అవుతాయి.',
    noOrdersYet: 'ఇంకా ఆర్డర్లు లేవు',
    browseMovies: 'సినిమాలు చూడండి',
    joinChannel: 'ఛానెల్‌లో చేరండి',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
  kn: {
    myOrders: 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು',
    support: 'ಸಹಾಯ',
    admin: 'Admin',
    buyNow: 'ಈಗ ಖರೀದಿಸಿ',
    details: 'ವಿವರಗಳು',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'ಪಾವತಿಸಿ ಮತ್ತು UTR ಪರಿಶೀಲಿಸಿ',
    purchaseComplete: 'ಖರೀದಿ ಪೂರ್ಣಗೊಂಡಿದೆ',
    howToBuy: 'ಖರೀದಿಸುವುದು ಹೇಗೆ?',
    supportTeam: 'ಸಹಾಯ ತಂಡ',
    guideTitle: 'ಸಿನಿಮಾ ಲಿಂಕ್ ಹೇಗೆ ಪಡೆಯುವುದು?',
    step1Title: 'QR Scan & Pay',
    step1Desc: 'ಯಾವುದೇ UPI ಆ್ಯಪ್ ಮೂಲಕ ನಿಖರ ಮೊತ್ತ ಪಾವತಿಸಿ',
    step2Title: '12-ಅಂಕಿಯ UTR ನಕಲಿಸಿ',
    step2Desc: 'ಪಾವತಿ ರಸೀದಿಯಿಂದ 12-ಅಂಕಿಯ UTR ಸಂಖ್ಯೆ ಪಡೆಯಿರಿ',
    step3Title: 'ಚಾನೆಲ್ ಸೇರಿ',
    step3Desc: 'UTR ಪರಿಶೀಲಿಸಿ ತಕ್ಷಣ Telegram ಲಿಂಕ್ ಪಡೆಯಿರಿ',
    instantLinkBadge: '✓ ತಕ್ಷಣದ ಒಂದು ಬಾರಿ ಲಿಂಕ್',
    oneTimeRuleBadge: '1 UTR = 1 ಆರ್ಡರ್',
    selectQrOption: 'QR ಆಯ್ಕೆಮಾಡಿ',
    anyUpiHint: 'ಯಾವುದೇ UPI ಆ್ಯಪ್ ಬಳಸಿ ಪಾವತಿಸಿ',
    scanWithAnyUpi: 'GPay, PhonePe, Paytm, BHIM ಅಥವಾ ಯಾವುದೇ UPI ಆ್ಯಪ್‌ನಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
    fixedAmountToPay: 'ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'QR ಕೋಡ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ',
    qrDownloadedHint: '✅ QR ಡೌನ್‌ಲೋಡ್ ಆಗಿದೆ! UPI ಆ್ಯಪ್‌ನಲ್ಲಿ ಗ್ಯಾಲರಿಯಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
    qrDownloadErrorHint: 'QR ಡೌನ್‌ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಸ್ಕ್ರೀನ್‌ಶಾಟ್ ತೆಗೆದು ಪಾವತಿಸಬಹುದು.',
    enterUtrLabel: '12-ಅಂಕಿಯ UPI UTR ಸಂಖ್ಯೆ ನಮೂದಿಸಿ',
    oneTimeUse: 'ಒಂದು ಬಾರಿ ಮಾತ್ರ',
    utrPlaceholder: 'ಉದಾ. 412345678901',
    verifyAndGetLink: 'UTR ಪರಿಶೀಲಿಸಿ ಮತ್ತು Telegram ಲಿಂಕ್ ಪಡೆಯಿರಿ',
    verifyingUtr: 'UTR ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ...',
    utrFooterNote: 'ಪಾವತಿಯ ನಂತರ 12-ಅಂಕಿಯ UTR ನಮೂದಿಸಿ Telegram ಲಿಂಕ್ ಪಡೆಯಿರಿ. ಒಂದು UTR ಒಂದು ಆರ್ಡರ್‌ಗೆ ಮಾತ್ರ.',
    invalidUtrError: 'ದಯವಿಟ್ಟು ಸರಿಯಾದ 12-ಅಂಕಿಯ UPI UTR ಸಂಖ್ಯೆ ನಮೂದಿಸಿ.',
    utrNotFoundError: 'UTR ಹೊಂದಿಕೆಯಾಗಿಲ್ಲ. ಪಾವತಿ ಪೂರ್ಣಗೊಳಿಸಿ ಸರಿಯಾದ 12-ಅಂಕಿಯ UTR ಮತ್ತೆ ನಮೂದಿಸಿ.',
    verifiedSuccessMsg: 'ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ! ನಿಮ್ಮ Telegram ಲಿಂಕ್ ಸಿದ್ಧವಾಗಿದೆ.',
    joinTelegramChannel: 'Telegram ಚಾನೆಲ್ ಸೇರಿ',
    oneTimeLinkWarning: '⚠️ ಒಂದು ಬಾರಿ ಲಿಂಕ್ — ಹಂಚಿಕೊಳ್ಳಬೇಡಿ. My Orders ನಲ್ಲೂ ಉಳಿಸಲಾಗಿದೆ.',
    myOrdersTitle: 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು',
    myOrdersSubtitle: 'ನೀವು ಖರೀದಿಸಿದ ಸಿನಿಮಾಗಳ ಲಿಂಕ್‌ಗಳು ಇಲ್ಲಿ ಉಳಿಯುತ್ತವೆ.',
    noOrdersYet: 'ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ',
    browseMovies: 'ಸಿನಿಮಾಗಳನ್ನು ನೋಡಿ',
    joinChannel: 'ಚಾನೆಲ್ ಸೇರಿ',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
  ml: {
    myOrders: 'എന്റെ ഓർഡറുകൾ',
    support: 'സഹായം',
    admin: 'Admin',
    buyNow: 'ഇപ്പോൾ വാങ്ങുക',
    details: 'വിവരങ്ങൾ',
    checkoutBadge: 'Fixed UPI + UTR Checkout',
    payAndVerify: 'പണമടച്ച് UTR പരിശോധിക്കുക',
    purchaseComplete: 'വാങ്ങൽ പൂർത്തിയായി',
    howToBuy: 'എങ്ങനെ വാങ്ങാം?',
    supportTeam: 'സപ്പോർട്ട് ടീം',
    guideTitle: 'സിനിമ ലിങ്ക് എങ്ങനെ ലഭിക്കും?',
    step1Title: 'QR Scan & Pay',
    step1Desc: 'ഏത് UPI ആപ്പിലൂടെയും കൃത്യമായ തുക അടയ്ക്കുക',
    step2Title: '12-അക്ക UTR കോപ്പി ചെയ്യുക',
    step2Desc: 'രസീതിൽ നിന്ന് 12-അക്ക UTR നമ്പർ എടുക്കുക',
    step3Title: 'ചാനലിൽ ചേരുക',
    step3Desc: 'UTR പരിശോധിച്ച് ഉടൻ Telegram ലിങ്ക് നേടുക',
    instantLinkBadge: '✓ തൽക്ഷണ ഒറ്റത്തവണ ലിങ്ക്',
    oneTimeRuleBadge: '1 UTR = 1 ഓർഡർ',
    selectQrOption: 'QR തിരഞ്ഞെടുക്കുക',
    anyUpiHint: 'ഏത് UPI ആപ്പ് ഉപയോഗിച്ചും അടയ്ക്കാം',
    scanWithAnyUpi: 'GPay, PhonePe, Paytm, BHIM അല്ലെങ്കിൽ ഏതെങ്കിലും UPI ആപ്പ് ഉപയോഗിച്ച് സ്കാൻ ചെയ്യുക',
    fixedAmountToPay: 'അടയ്ക്കേണ്ട തുക',
    upiVpaLabel: 'UPI ID:',
    downloadQr: 'QR കോഡ് ഡൗൺലോഡ് ചെയ്യുക',
    qrDownloadedHint: '✅ QR ഡൗൺലോഡ് ആയി! UPI ആപ്പിൽ ഗാലറിയിൽ നിന്ന് സ്കാൻ ചെയ്യുക.',
    qrDownloadErrorHint: 'QR ഡൗൺലോഡ് ചെയ്യാൻ കഴിഞ്ഞില്ല. സ്ക്രീൻഷോട്ട് എടുത്തും ഉപയോഗിക്കാം.',
    enterUtrLabel: '12-അക്ക UPI UTR നമ്പർ നൽകുക',
    oneTimeUse: 'ഒരു തവണ മാത്രം',
    utrPlaceholder: 'ഉദാ. 412345678901',
    verifyAndGetLink: 'UTR പരിശോധിച്ച് Telegram ലിങ്ക് നേടുക',
    verifyingUtr: 'UTR പരിശോധിക്കുന്നു...',
    utrFooterNote: 'പണമടച്ച ശേഷം 12-അക്ക UTR നൽകി Telegram ലിങ്ക് നേടുക. ഒരു UTR ഒരു ഓർഡറിന് മാത്രമേ സാധുതയുള്ളൂ.',
    invalidUtrError: 'ശരിയായ 12-അക്ക UPI UTR നമ്പർ നൽകുക.',
    utrNotFoundError: 'UTR പൊരുത്തപ്പെടുന്നില്ല. പേയ്‌മെന്റ് പൂർത്തിയാക്കി ശരിയായ 12-അക്ക UTR വീണ്ടും നൽകുക.',
    verifiedSuccessMsg: 'പേയ്‌മെന്റ് സ്ഥിരീകരിച്ചു! നിങ്ങളുടെ Telegram ലിങ്ക് തയ്യാറാണ്.',
    joinTelegramChannel: 'Telegram ചാനലിൽ ചേരുക',
    oneTimeLinkWarning: '⚠️ ഒറ്റത്തവണ ലിങ്ക് — പങ്കിടരുത്. My Orders-ലും സേവ് ചെയ്തിട്ടുണ്ട്.',
    myOrdersTitle: 'എന്റെ ഓർഡറുകൾ',
    myOrdersSubtitle: 'നിങ്ങൾ വാങ്ങിയ സിനിമകളുടെ ലിങ്കുകൾ ഇവിടെ സൂക്ഷിച്ചിരിക്കും.',
    noOrdersYet: 'ഇതുവരെ ഓർഡറുകൾ ഇല്ല',
    browseMovies: 'സിനിമകൾ കാണുക',
    joinChannel: 'ചാനലിൽ ചേരുക',
    statusVerified: 'Verified',
    statusPending: 'Pending',
    statusExpired: 'Expired',
    statusEnterUtr: 'Enter UTR',
  },
};

export function getSavedLanguage(): AppLanguage {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY) as AppLanguage | null;
    if (saved && saved in TRANSLATIONS) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'hinglish';
}

export function saveLanguagePreference(lang: AppLanguage) {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage errors
  }
}
