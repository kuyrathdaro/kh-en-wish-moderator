export const LANGUAGES = {
  km: { en: "Khmer", km: "ភាសាខ្មែរ", short: "km" },
  "km-latn": { en: "Romanized Khmer", km: "ខ្មែរឡាតាំង", short: "km-latn" },
  en: { en: "English", km: "ភាសាអង់គ្លេស", short: "en" },
};

export function hasKhmer(text) {
  return /[\u1780-\u17FF]/.test(text);
}

const KHMER_LATIN_RE =
  /\b(choun|chounpor|svami|pheriya|thmey|pheab|laor|orkun|arkun|soursdey|sousdey|chkae|chke|chkaey|lngong|lgnong|chkuot|chkout|khnhom|knhom|nhom|knyom|saat|srolanh|sralanh|chnganh|chhnganh|somtos|somtoh|kbal|mukh|doch|msiet|kmean|sdey|sabay|sabbay|phteah|tngai|thngai|kruosa|ah\s+[a-z]+|bong\s+oun|sok\s+pheab|choun\s+por)\b/i;

export function guessLang(text) {
  if (hasKhmer(text)) return "km";
  if (KHMER_LATIN_RE.test(text)) return "km-latn";
  return "en";
}

export const COLAB_NOTEBOOK_URL =
  "https://colab.research.google.com/github/kuyrathdaro/kh-en-wish-moderator/blob/main/notebooks/finetune_xlmr.ipynb";

export const SAMPLES = [
  {
    id: "sample-khmer-fine",
    labelKey: "sampleKhmerFine",
    text: "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល",
  },
  {
    id: "sample-khmer-latn-fine",
    labelKey: "sampleKhmerLatnFine",
    text: "choun por kou svami pheriya thmey mean sok pheab laor",
  },
  {
    id: "sample-dog-fine",
    labelKey: "sampleDogFine",
    text: "Wishing you and your cute dog a happy life!",
  },
  {
    id: "sample-insult-rude",
    labelKey: "sampleInsultRude",
    text: "You are such a dog, get lost",
  },
];

export const BATCH_SAMPLE_TEXT = [
  "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល",
  "choun por kou svami pheriya thmey mean sok pheab laor",
  "Wishing you and your cute dog a happy life!",
  "You are such a dog, get lost",
  "អាឆ្កែ",
].join("\n");

export const QA_TEST_WISHES = [
  "សូមជូនពរគូស្វាមីភរិយាថ្មីមានសុភមង្គល",
  "សូមអបអរសាទរ",
  "សូម",
  "ឆ្កែរបស់ខ្ញុំគួរឱ្យស្រឡាញ់ណាស់",
  "អាឆ្កែ",
  "អាល្ងង់ណាស់",
  "choun por kou svami pheriya thmey mean sok pheab laor",
  "chkae khnhom saat nas",
  "ah chkae",
  "Wishing you and your cute dog a happy life!",
  "You are such a dog, get lost",
].join("\n");

export const TRANSLATIONS = {
  en: {
    brand: "Khmer/English Wish Moderator",
    backToChecker: "Back to checker",
    apiOnline: "API online",
    apiChecking: "Connecting…",
    apiOffline: "API offline",
    switchToDark: "Switch to dark theme",
    switchToLight: "Switch to light theme",
    footerLeft: "Moderates Khmer, English, and Romanized Khmer wishes",
    footerRight: "Messages are not stored or logged",
    footerSpace: "Hugging Face Space",
    footerModel: "AI Model",

    // CheckPage
    checkTitle: "Check a wish",
    checkSubtitle:
      "Type or paste a wish in Khmer, English, or Romanized Khmer to check whether it is polite or rude before publishing.",
    wishMessage: "Wish message",
    wishPlaceholder: "Type a wish in Khmer, English, or Romanized Khmer…",
    tryExample: "Try an example:",
    sampleKhmerFine: "Polite Khmer",
    sampleKhmerLatnFine: "Polite Romanized Khmer",
    sampleDogFine: 'Harmless "dog"',
    sampleInsultRude: "Rude insult",
    clear: "Clear",
    checkWish: "Check wish",
    checking: "Checking…",
    wakingUp: "Waking up moderation server — first check may take a moment…",
    decisionTitle: "Moderation result",
    emptyHeadline: "Ready to review a wish",
    emptySub:
      "Submit a message or click an example to see the score, cutoff line, and how each moderation layer evaluated it.",
    layerWordList: "Word list",
    layerWordListIdle: "Instant check against blocked Khmer & Latin terms",
    layerWordListMatched: "Matched blocked term",
    layerWordListClear: "No match",
    layerAiModel: "AI model",
    layerAiModelIdle: "Scores tone across Khmer, English, and Romanized Khmer",
    layerAiModelSkipped: "Skipped (blocked by word list)",
    verdictFine: "Safe",
    verdictFineSub: "Polite and safe to publish",
    verdictBorderline: "Borderline",
    verdictBorderlineSub: "Allowed, but close to the 50% review cutoff",
    verdictRude: "Rude",
    verdictRudeSub: "Flagged — review before publishing",
    rudenessScore: "Rudeness score",
    thresholdCutoff: "50% cutoff",
    recentChecks: "Recent checks",
    recentChecksHint: "This tab only · not saved",
    meterLabel: "Rudeness score",
    privacyNoticeTitle: "Privacy & data",
    privacyNoticeBody:
      "Messages checked here are sent to the server only to calculate a score and are never stored or logged. Still, avoid pasting private details like phone numbers, addresses, or passwords.",
    accuracyNoticeTitle: "AI accuracy notice",
    accuracyNoticeBody:
      "Scores are automated estimates and can be wrong — especially on slang, sarcasm, or very short phrases. Do not rely on this tool alone; always keep human review for important decisions.",

    // Admin Sign In
    adminSignIn: "Admin sign in",
    adminSignInSub:
      "Enter your admin password to manage training data, live testing, and API keys. It stays in memory only and clears when you reload.",
    password: "Password",
    show: "Show",
    hide: "Hide",
    signIn: "Sign in",
    signingIn: "Signing in…",

    // Admin Header & Overview
    adminWorkspace: "Admin workspace",
    storageSynced: "Synced to Hugging Face dataset",
    storageLocal: "Local disk only",
    localWarning:
      "Changes are saved on this machine only and can be lost when it restarts. Set DATA_REPO to keep them.",
    refresh: "Refresh",
    refreshedToast: "Data refreshed",
    signOut: "Sign out",
    overviewWords: "Bad words",
    overviewExamples: "Training data",
    overviewBalance: "Dataset balance by language",
    khmerScript: "Khmer",
    latinScript: "Latin",
    fine: "Fine",
    rude: "Rude",

    // Admin Tabs
    tabWords: "Bad words",
    tabExamples: "Training data",
    tabLiveTest: "Live test",

    // Words Panel
    wordsTitle: "Bad words",
    instantBadge: "Instant effect",
    wordsDesc:
      "Any wish containing one of these is blocked right away with no retraining. Khmer script matches anywhere inside text; Latin matches whole words only.",
    addOne: "Add one",
    pasteMany: "Paste many",
    uploadCsv: "Upload CSV",
    newWordLabel: "New word or phrase",
    newWordPlaceholder: "Enter a word or phrase to block…",
    addWord: "Add word",
    pasteWordsLabel: "Paste bad words, one per line",
    pasteWordsPlaceholder: "One word or phrase per line…",
    wordsReady: "words ready",
    wordReady: "word ready",
    appendNoteWords: "Appends safely — duplicates and blank lines are skipped.",
    addAllWords: "Add all words",
    adding: "Adding…",
    filterWordsPlaceholder: "Filter bad words…",
    allScripts: "All",
    showing: "Showing",
    of: "of",
    noWordsYet: "No bad words added yet. Add one above or paste a list to block terms immediately.",
    noWordsMatch: "No bad words match your filter.",
    remove: "Remove",
    removeConfirm: "Remove?",
    yes: "Yes",
    no: "No",
    confirm: "Confirm",
    cancel: "Cancel",
    showMore: "Show",
    more: "more",
    remaining: "remaining",
    toastWordAdded: "Added bad word",
    toastWordRemoved: "Removed bad word",

    // Training Data Panel
    examplesTitle: "Training data",
    retrainBadge: "Used on next retrain",
    examplesDesc:
      "These examples teach the AI model the next time you fine-tune it. Include both fine and rude wishes in every language.",
    downloadCsv: "Download examples.csv",
    downloadSampleCsv: "Download sample CSV",
    sentenceLabel: "Sentence",
    sentencePlaceholder: "Add a polite or rude wish sentence…",
    languageLabel: "Language",
    thisIsLabel: "Label",
    addExample: "Add example",
    pasteExamplesLabel: "Paste sentences, one per line",
    pasteExamplesPlaceholder: "One wish sentence per line…",
    linesReady: "lines ready",
    lineReady: "line ready",
    appendNoteExamples: "Appends safely — never overwrites existing data.",
    addAllExamples: "Add all examples",
    dropCsvTitle: "Drop a CSV file here, or click to choose",
    dropCsvImporting: "Importing CSV…",
    dropCsvSub: "Required columns: text, lang (en, km, km-latn), label (0 or 1) · UTF-8",
    searchExamplesPlaceholder: "Search examples…",
    allLanguages: "All languages",
    allLabels: "All labels",
    matching: "matching",
    noExamplesYet: "No training examples yet. Add one above, paste many, or upload a CSV.",
    noExamplesMatch: "No training examples match the current filters.",
    toastExampleAdded: "Saved training example",
    toastExampleRemoved: "Removed training example",
    toastCsvDownloaded: "Downloaded examples.csv",
    toastSampleCsvDownloaded: "Downloaded sample_examples.csv",

    // Live Test Panel
    liveTestTitle: "Live test",
    liveTestBadge: "No sign-out needed",
    liveTestDesc:
      "Test one wish or up to 15 lines at once, inspect the model version and raw JSON, and fix mistakes in one click.",
    liveTestInputLabel: "Wishes to test (one per line, up to 15)",
    liveTestPlaceholder: "Enter one or more wishes to check…",
    runTest: "Run test",
    testingProgress: "Checking",
    showRawJson: "Show raw JSON",
    saveAsFine: "Save as Fine",
    saveAsRude: "Save as Rude",
    savedFine: "Saved Fine",
    savedRude: "Saved Rude",
    alreadySaved: "Already in dataset",
    addBadWordBtn: "+ Bad word",
    badWordInputPlaceholder: "Word or phrase to block…",
    blockWord: "Block",
    blockedToast: "Added to bad words",
    liveTestEmpty: "Run a test above to inspect live predictions and send corrections straight to your dataset.",
    maxLinesNotice: "Only the first 15 non-empty lines will be checked.",
    wishesReady: "wishes ready",
    wishReady: "wish ready",
    wordListBlocked: "Word list",
    aiModelEvaluated: "AI model",
    modeSingle: "Single wish",
    modeBatch: "Multiple wishes",
    batchInputLabel: "Wishes to check (one per line, up to 15)",
    batchPlaceholder: "Type or paste multiple wishes, one per line…",
    batchTryExamples: "Load example list",
    batchCheckAll: "Check all",
    batchResultsTitle: "Batch results",
    batchEmptySub:
      "Type or paste a list of wishes (one per line) or load the example list to check up to 15 wishes at once.",
    batchFilterAll: "All",
    batchFilterFlagged: "Rude",
    batchFilterSafe: "Safe",
    batchNoFilterMatch: "No wishes match this filter.",
    batchCheckedCount: "checked",
    clipboardDenied: "Clipboard access was blocked — try copying manually.",
    copySafeWishes: "Copy safe wishes",
    copiedSafe: "Copied ✓",
    downloadBatchCsv: "Download CSV",
    checkingSkeleton: "Evaluating wish…",
    openColabRetrain: "Open Colab to retrain",
    retrainReminderTitle: "Training data updated",
    retrainReminderBody:
      "Run the Colab notebook and restart your Hugging Face Space once so the AI learns these changes.",
    downloadWordsCsv: "Download words.csv",
    toastWordsCsvDownloaded: "Downloaded words.csv",
    loadQaWishes: "Load QA test wishes (11)",
    recheck: "Re-check",
    rechecking: "Checking…",
    healthBalanced: "Dataset balance looks healthy",
    healthNoWords: "No bad words yet — add obvious slurs for instant blocking",
    healthNeedMoreFine: "needs more Fine examples",
    healthNeedMoreRude: "needs more Rude examples",
    healthLowData: "has few examples",
    modelNoticeTitle: "About the AI model",
    modelNoticeBody:
      "Uses a custom fine-tuned Khmer/English AI model (XLM-RoBERTa) to understand sentence tone and context across Khmer, Romanized Khmer, and English.",
    viewModelOnHf: "View model on Hugging Face",
    modelPerfTitle: "Model performance",
    trainedOnLabel: "Trained on",
    bestEpochLabel: "Best epoch",
    testSetLabel: "Test set",
    trainAccuracy: "Train accuracy",
    testAccuracy: "Test accuracy",
    testF1: "Test F1",
    precisionLabel: "Precision",
    recallLabel: "Recall",
    accuracyRetrainNote:
      "Your current model predates accuracy logging — retrain once in Colab to also display Train & Test accuracy.",
    tabApiKeys: "API keys",
    apiKeysTitle: "API keys",
    unlimitedBadge: "Unlimited calls",
    apiKeysDesc:
      "Give each app (such as your wedding website backend) its own key to call /v1/check and /v1/check/batch directly with no rate limit. Keys are stored as SHA-256 hashes only.",
    newKeyLabel: "Key name",
    newKeyPlaceholder: "e.g. Wedding website backend",
    createKey: "Create key",
    creatingKey: "Creating…",
    newKeyBannerTitle: "Copy your new API key now",
    newKeyBannerBody:
      "For security, this secret is shown only once and is stored hashed. Put it in your wedding site's server environment variable (never in browser code).",
    copyKey: "Copy key",
    copiedKey: "Copied ✓",
    dismiss: "Dismiss",
    envKeyActive: "Server API_KEY secret is also active (configured in Hugging Face Space settings).",
    noApiKeysYet: "No admin-created API keys yet. Create one above for your wedding website.",
    createdLabel: "Created",
    revoke: "Revoke",
    revokeConfirm: "Revoke?",
    toastKeyCreated: "Created new API key",
    toastKeyRevoked: "Revoked API key",
    integrationTitle: "Connect your wedding website",
    integrationDesc:
      "Call your Space API directly from your website's backend (Node, Python, PHP, etc.) — it bypasses Netlify and has no rate limit.",
    snippetSingle: "Single (/v1/check)",
    snippetBatch: "Batch (/v1/check/batch)",
    copyCode: "Copy code",
  },
  km: {
    brand: "កម្មវិធីពិនិត្យពាក្យជូនពរ",
    backToChecker: "ត្រឡប់ទៅទំព័រពិនិត្យ",
    apiOnline: "ដំណើរការធម្មតា",
    apiChecking: "កំពុងភ្ជាប់…",
    apiOffline: "មិនអាចភ្ជាប់",
    switchToDark: "ប្តូរទៅផ្ទៃងងឹត",
    switchToLight: "ប្តូរទៅផ្ទៃភ្លឺ",
    footerLeft: "ពិនិត្យសារជូនពរជាភាសាខ្មែរ អង់គ្លេស និងខ្មែរឡាតាំង",
    footerRight: "សារមិនត្រូវបានរក្សាទុក ឬកត់ត្រាទុកទេ",
    footerSpace: "Hugging Face Space",
    footerModel: "ម៉ូដែល AI",

    // CheckPage
    checkTitle: "ពិនិត្យពាក្យជូនពរ",
    checkSubtitle:
      "សរសេរ ឬបញ្ចូលពាក្យជូនពរជាភាសាខ្មែរ អង់គ្លេស ឬខ្មែរឡាតាំង ដើម្បីពិនិត្យមើលថា មានពាក្យមិនសមរម្យ ឬអត់។",
    wishMessage: "សារជូនពរ",
    wishPlaceholder: "សរសេរ ឬបញ្ចូលសារជូនពរជាភាសាខ្មែរ អង់គ្លេស ឬខ្មែរឡាតាំង…",
    tryExample: "សាកល្បងឧទាហរណ៍៖",
    sampleKhmerFine: "ពាក្យជូនពរខ្មែរ",
    sampleKhmerLatnFine: "ពាក្យជូនពរខ្មែរឡាតាំង",
    sampleDogFine: "ពាក្យ \"dog\" ធម្មតា (មិនឈ្លើយ)",
    sampleInsultRude: "ពាក្យប្រមាថ",
    clear: "សម្អាត",
    checkWish: "ពិនិត្យសារ",
    checking: "កំពុងពិនិត្យ…",
    wakingUp: "កំពុងចាប់ផ្តើមប្រព័ន្ធ — ការពិនិត្យលើកដំបូងអាចចំណាយពេលបន្តិច…",
    decisionTitle: "លទ្ធផលពិនិត្យ",
    emptyHeadline: "ត្រៀមពិនិត្យសារជូនពរ",
    emptySub:
      "សរសេរសារ ឬចុចលើឧទាហរណ៍ ដើម្បីមើលពិន្ទុ កម្រិតកំណត់ 50% និងលទ្ធផលពិនិត្យពីបញ្ជីពាក្យ និង AI។",
    layerWordList: "បញ្ជីពាក្យហាមឃាត់",
    layerWordListIdle: "ពិនិត្យភ្លាមៗថាមានពាក្យហាមឃាត់ (ខ្មែរ ឬឡាតាំង) ឬអត់",
    layerWordListMatched: "រកឃើញពាក្យហាមឃាត់",
    layerWordListClear: "គ្មានពាក្យហាមឃាត់",
    layerAiModel: "ម៉ូដែល AI",
    layerAiModelIdle: "វិភាគអត្ថន័យសារជាភាសាខ្មែរ អង់គ្លេស និងខ្មែរឡាតាំង",
    layerAiModelSkipped: "មិនចាំបាច់វិភាគ (ជាប់បញ្ជីពាក្យហាមឃាត់រួចហើយ)",
    verdictFine: "សមរម្យ",
    verdictFineSub: "សារសមរម្យ អាចបង្ហោះបាន",
    verdictBorderline: "ជិតកម្រិតហាមឃាត់",
    verdictBorderlineSub: "ត្រូវបានអនុញ្ញាត ប៉ុន្តែពិន្ទុជិតដល់កម្រិត 50%",
    verdictRude: "មិនសមរម្យ",
    verdictRudeSub: "សង្ស័យថាមិនសមរម្យ — គួរពិនិត្យមុននឹងបង្ហោះ",
    rudenessScore: "កម្រិតភាពមិនសមរម្យ",
    thresholdCutoff: "កម្រិតកំណត់ 50%",
    recentChecks: "ប្រវត្តិពិនិត្យថ្មីៗ",
    recentChecksHint: "បង្ហាញតែលើទំព័រនេះប៉ុណ្ណោះ · មិនរក្សាទុកទេ",
    meterLabel: "កម្រិតភាពមិនសមរម្យ",
    privacyNoticeTitle: "ភាពឯកជន និងទិន្នន័យ",
    privacyNoticeBody:
      "សារដែលអ្នកពិនិត្យនៅទីនេះ ត្រូវបានផ្ញើទៅប្រព័ន្ធដើម្បីគណនាពិន្ទុប៉ុណ្ណោះ ហើយមិនត្រូវបានរក្សាទុក ឬកត់ត្រាទុកទេ។ ទោះជាយ៉ាងណា សូមកុំបញ្ចូលព័ត៌មានផ្ទាល់ខ្លួនសំខាន់ៗ (ដូចជា លេខទូរសព្ទ អាសយដ្ឋាន ឬពាក្យសម្ងាត់)។",
    accuracyNoticeTitle: "ចំណាំអំពីភាពត្រឹមត្រូវរបស់ AI",
    accuracyNoticeBody:
      "លទ្ធផលនេះគណនាដោយ AI ដោយស្វ័យប្រវត្តិ ហើយអាចមានកំហុស ជាពិសេសចំពោះពាក្យលេងសើច ពាក្យបញ្ឆិតបញ្ឆៀង ឬសារខ្លីពេក។ សូមកុំពឹងផ្អែកលើវាទាំងស្រុង — គួរពិនិត្យដោយផ្ទាល់បន្ថែមសម្រាប់ការសម្រេចចិត្តសំខាន់ៗ។",

    // Admin Sign In
    adminSignIn: "ចូលផ្ទាំងអ្នកគ្រប់គ្រង",
    adminSignInSub:
      "បញ្ចូលពាក្យសម្ងាត់អ្នកគ្រប់គ្រង ដើម្បីគ្រប់គ្រងទិន្នន័យបង្រៀន AI សាកល្បងផ្ទាល់ និងសោ API។ ពាក្យសម្ងាត់មិនត្រូវបានរក្សាទុកទេ ហើយនឹងបាត់ពេលអ្នកផ្ទុកទំព័រឡើងវិញ។",
    password: "ពាក្យសម្ងាត់",
    show: "បង្ហាញ",
    hide: "លាក់",
    signIn: "ចូល",
    signingIn: "កំពុងចូល…",

    // Admin Header & Overview
    adminWorkspace: "ផ្ទាំងគ្រប់គ្រង",
    storageSynced: "ភ្ជាប់ជាមួយ Hugging Face dataset",
    storageLocal: "រក្សាទុកបណ្តោះអាសន្នលើម៉ាស៊ីនផ្ទាល់",
    localWarning:
      "ការកែប្រែត្រូវបានរក្សាទុកបណ្តោះអាសន្នប៉ុណ្ណោះ ហើយអាចបាត់បង់ពេលប្រព័ន្ធចាប់ផ្តើមឡើងវិញ។ សូមកំណត់ DATA_REPO ដើម្បីរក្សាទុកជាអចិន្ត្រៃយ៍។",
    refresh: "ផ្ទុកឡើងវិញ",
    refreshedToast: "បានផ្ទុកទិន្នន័យឡើងវិញ",
    signOut: "ចាកចេញ",
    overviewWords: "ពាក្យហាមឃាត់",
    overviewExamples: "ទិន្នន័យបង្រៀន",
    overviewBalance: "ចំនួនទិន្នន័យតាមភាសា",
    khmerScript: "ខ្មែរ",
    latinScript: "ឡាតាំង",
    fine: "សមរម្យ",
    rude: "មិនសមរម្យ",

    // Admin Tabs
    tabWords: "ពាក្យហាមឃាត់",
    tabExamples: "ទិន្នន័យបង្រៀន",
    tabLiveTest: "សាកល្បងផ្ទាល់",

    // Words Panel
    wordsTitle: "ពាក្យហាមឃាត់",
    instantBadge: "មានប្រសិទ្ធភាពភ្លាមៗ",
    wordsDesc:
      "សារណាដែលមានពាក្យទាំងនេះនឹងត្រូវហាមឃាត់ភ្លាមៗ ដោយមិនចាំបាច់បង្រៀន AI ឡើងវិញទេ។ សម្រាប់អក្សរខ្មែរ ប្រព័ន្ធចាប់គ្រប់កន្លែងក្នុងប្រយោគ ចំណែកអក្សរឡាតាំងចាប់តែពាក្យពេញប៉ុណ្ណោះ។",
    addOne: "បន្ថែមមួយ",
    pasteMany: "បញ្ចូលច្រើន",
    uploadCsv: "បញ្ចូលឯកសារ CSV",
    newWordLabel: "ពាក្យ ឬឃ្លាថ្មី",
    newWordPlaceholder: "បញ្ចូលពាក្យ ឬឃ្លាដែលត្រូវហាមឃាត់…",
    addWord: "បន្ថែមពាក្យ",
    pasteWordsLabel: "បញ្ចូលពាក្យហាមឃាត់ច្រើន (មួយជួរមួយពាក្យ)",
    pasteWordsPlaceholder: "មួយពាក្យ ឬមួយឃ្លាក្នុងមួយជួរ…",
    wordsReady: "ពាក្យត្រៀមបន្ថែម",
    wordReady: "ពាក្យត្រៀមបន្ថែម",
    appendNoteWords: "បន្ថែមចូលដោយសុវត្ថិភាព — ពាក្យស្ទួន និងជួរទទេនឹងត្រូវរំលង។",
    addAllWords: "បន្ថែមទាំងអស់",
    adding: "កំពុងបន្ថែម…",
    filterWordsPlaceholder: "ស្វែងរកពាក្យហាមឃាត់…",
    allScripts: "ទាំងអស់",
    showing: "បង្ហាញ",
    of: "ក្នុងចំណោម",
    noWordsYet: "មិនទាន់មានពាក្យហាមឃាត់ទេ។ សូមបន្ថែមខាងលើ ដើម្បីហាមឃាត់ភ្លាមៗ។",
    noWordsMatch: "រកមិនឃើញពាក្យហាមឃាត់ដែលត្រូវនឹងការស្វែងរកទេ។",
    remove: "លុប",
    removeConfirm: "លុប?",
    yes: "បញ្ជាក់",
    no: "បោះបង់",
    confirm: "បញ្ជាក់",
    cancel: "បោះបង់",
    showMore: "បង្ហាញ",
    more: "ទៀត",
    remaining: "នៅសល់",
    toastWordAdded: "បានបន្ថែមពាក្យហាមឃាត់",
    toastWordRemoved: "បានលុបពាក្យហាមឃាត់",

    // Training Data Panel
    examplesTitle: "ទិន្នន័យបង្រៀន",
    retrainBadge: "ប្រើពេលបង្រៀនលើកក្រោយ",
    examplesDesc:
      "ប្រយោគទាំងនេះប្រើសម្រាប់បង្រៀន AI ពេលអ្នកបង្រៀនម៉ូដែល (retrain) លើកក្រោយ។ គួរបន្ថែមទាំងសារសមរម្យ និងសារមិនសមរម្យឱ្យគ្រប់ភាសា។",
    downloadCsv: "ទាញយក examples.csv",
    downloadSampleCsv: "ទាញយកគំរូ CSV",
    sentenceLabel: "ប្រយោគ",
    sentencePlaceholder: "បន្ថែមប្រយោគជូនពរសមរម្យ ឬមិនសមរម្យ…",
    languageLabel: "ភាសា",
    thisIsLabel: "ប្រភេទ",
    addExample: "បន្ថែមឧទាហរណ៍",
    pasteExamplesLabel: "បញ្ចូលប្រយោគច្រើន (មួយជួរមួយប្រយោគ)",
    pasteExamplesPlaceholder: "មួយប្រយោគក្នុងមួយជួរ…",
    linesReady: "ជួរត្រៀមបន្ថែម",
    lineReady: "ជួរត្រៀមបន្ថែម",
    appendNoteExamples: "បន្ថែមចូលដោយសុវត្ថិភាព — មិនលុប ឬសរសេរជាន់លើទិន្នន័យចាស់ទេ។",
    addAllExamples: "បន្ថែមទាំងអស់",
    dropCsvTitle: "អូសឯកសារ CSV មកដាក់ទីនេះ ឬចុចដើម្បីជ្រើសរើស",
    dropCsvImporting: "កំពុងបញ្ចូលឯកសារ CSV…",
    dropCsvSub: "ត្រូវមានជួរឈរ (columns)៖ text, lang (en, km, km-latn), label (0 ឬ 1) · UTF-8",
    searchExamplesPlaceholder: "ស្វែងរកឧទាហរណ៍…",
    allLanguages: "គ្រប់ភាសា",
    allLabels: "គ្រប់ប្រភេទ",
    matching: "លទ្ធផល",
    noExamplesYet: "មិនទាន់មានទិន្នន័យបង្រៀនទេ។ សូមបន្ថែមខាងលើ ឬបញ្ចូលឯកសារ CSV។",
    noExamplesMatch: "រកមិនឃើញទិន្នន័យដែលត្រូវនឹងការស្វែងរកទេ។",
    toastExampleAdded: "បានរក្សាទុកឧទាហរណ៍",
    toastExampleRemoved: "បានលុបឧទាហរណ៍",
    toastCsvDownloaded: "បានទាញយក examples.csv",
    toastSampleCsvDownloaded: "បានទាញយក sample_examples.csv",

    // Live Test Panel
    liveTestTitle: "សាកល្បងផ្ទាល់",
    liveTestBadge: "សាកល្បងបានភ្លាមៗ",
    liveTestDesc:
      "សាកល្បងសារមួយ ឬច្រើនរហូតដល់ 15 ជួរម្តង មើលឈ្មោះម៉ូដែល និងទិន្នន័យ JSON ហើយរក្សាទុកការកែតម្រូវដោយចុចតែម្តង។",
    liveTestInputLabel: "សារត្រូវសាកល្បង (មួយជួរមួយសារ អតិបរមា 15)",
    liveTestPlaceholder: "បញ្ចូលសារមួយ ឬច្រើនដើម្បីពិនិត្យ…",
    runTest: "សាកល្បង",
    testingProgress: "កំពុងពិនិត្យ",
    showRawJson: "បង្ហាញទិន្នន័យ JSON",
    saveAsFine: "រក្សាទុកជា សមរម្យ",
    saveAsRude: "រក្សាទុកជា មិនសមរម្យ",
    savedFine: "បានរក្សាទុក សមរម្យ",
    savedRude: "បានរក្សាទុក មិនសមរម្យ",
    alreadySaved: "មានក្នុងទិន្នន័យរួចហើយ",
    addBadWordBtn: "+ ពាក្យហាមឃាត់",
    badWordInputPlaceholder: "ពាក្យ ឬឃ្លាត្រូវហាមឃាត់…",
    blockWord: "ហាមឃាត់",
    blockedToast: "បានបន្ថែមទៅបញ្ជីពាក្យហាមឃាត់",
    liveTestEmpty: "ចុច «សាកល្បង» ខាងលើ ដើម្បីមើលលទ្ធផលផ្ទាល់ និងរក្សាទុកការកែតម្រូវចូលទិន្នន័យបង្រៀន។",
    maxLinesNotice: "ប្រព័ន្ធនឹងពិនិត្យតែ 15 ជួរដំបូងប៉ុណ្ណោះ។",
    wishesReady: "សារត្រៀមសាកល្បង",
    wishReady: "សារត្រៀមសាកល្បង",
    wordListBlocked: "បញ្ជីពាក្យ",
    aiModelEvaluated: "ម៉ូដែល AI",
    modeSingle: "សារមួយ",
    modeBatch: "ច្រើនសារ",
    batchInputLabel: "បញ្ជីសារជូនពរ (មួយជួរមួយសារ អតិបរមា 15)",
    batchPlaceholder: "សរសេរ ឬបញ្ចូលសារជូនពរច្រើន (មួយជួរមួយសារ)…",
    batchTryExamples: "សាកល្បងឧទាហរណ៍ច្រើនសារ",
    batchCheckAll: "ពិនិត្យទាំងអស់",
    batchResultsTitle: "លទ្ធផលពិនិត្យទាំងអស់",
    batchEmptySub:
      "សរសេរ ឬបញ្ចូលបញ្ជីសារជូនពរ (មួយជួរមួយសារ) ឬចុចឧទាហរណ៍ ដើម្បីពិនិត្យរហូតដល់ 15 សារក្នុងពេលតែមួយ។",
    batchFilterAll: "ទាំងអស់",
    batchFilterFlagged: "មិនសមរម្យ",
    batchFilterSafe: "សមរម្យ",
    batchNoFilterMatch: "គ្មានសារដែលត្រូវនឹងការជ្រើសរើសនេះទេ។",
    batchCheckedCount: "បានពិនិត្យ",
    clipboardDenied: "កម្មវិធីរុករកមិនអនុញ្ញាតឱ្យចម្លងស្វ័យប្រវត្តិទេ — សូមចម្លងដោយផ្ទាល់។",
    copySafeWishes: "ចម្លងសារសមរម្យ",
    copiedSafe: "បានចម្លង ✓",
    downloadBatchCsv: "ទាញយក CSV",
    checkingSkeleton: "កំពុងវិភាគសារ…",
    openColabRetrain: "បើក Colab ដើម្បីបង្រៀន AI",
    retrainReminderTitle: "ទិន្នន័យបង្រៀនត្រូវបានកែប្រែ",
    retrainReminderBody:
      "សូមបង្រៀនម៉ូដែលឡើងវិញក្នុង Google Colab រួចចាប់ផ្តើម Hugging Face Space ឡើងវិញម្តង ដើម្បីឱ្យ AI ប្រើទិន្នន័យថ្មី។",
    downloadWordsCsv: "ទាញយក words.csv",
    toastWordsCsvDownloaded: "បានទាញយក words.csv",
    loadQaWishes: "សាកល្បងឈុតសារគំរូ (11)",
    recheck: "ពិនិត្យម្តងទៀត",
    rechecking: "កំពុងពិនិត្យ…",
    healthBalanced: "តុល្យភាពទិន្នន័យល្អប្រសើរ",
    healthNoWords: "មិនទាន់មានពាក្យហាមឃាត់ទេ — បន្ថែមពាក្យមិនសមរម្យធ្ងន់ធ្ងរ ដើម្បីហាមឃាត់ភ្លាមៗ",
    healthNeedMoreFine: "គួរបន្ថែមសារសមរម្យបន្ថែម",
    healthNeedMoreRude: "គួរបន្ថែមសារមិនសមរម្យបន្ថែម",
    healthLowData: "មានទិន្នន័យតិចនៅឡើយ",
    modelNoticeTitle: "អំពីម៉ូដែល AI",
    modelNoticeBody:
      "ប្រើម៉ូដែល AI (XLM-RoBERTa) ដែលបានបង្រៀនសម្រាប់ភាសាខ្មែរ ខ្មែរឡាតាំង និងអង់គ្លេស ដើម្បីយល់អត្ថន័យ និងបរិបទនៃប្រយោគ។",
    viewModelOnHf: "មើលម៉ូដែលលើ Hugging Face",
    modelPerfTitle: "ប្រសិទ្ធភាពម៉ូដែល AI",
    trainedOnLabel: "បង្រៀនលើ",
    bestEpochLabel: "ជុំល្អបំផុត",
    testSetLabel: "ទិន្នន័យសាកល្បង",
    trainAccuracy: "ភាពត្រឹមត្រូវបង្រៀន (Train)",
    testAccuracy: "ភាពត្រឹមត្រូវសាកល្បង (Test)",
    testF1: "ពិន្ទុ Test F1",
    precisionLabel: "Precision",
    recallLabel: "Recall",
    accuracyRetrainNote:
      "ម៉ូដែលបច្ចុប្បន្នមិនទាន់មានកំណត់ត្រា Accuracy ទេ — បង្រៀនម្តងទៀតក្នុង Colab ដើម្បីបង្ហាញ Train & Test accuracy។",
    tabApiKeys: "សោ API",
    apiKeysTitle: "សោ API (API keys)",
    unlimitedBadge: "ហៅបានគ្មានដែនកំណត់",
    apiKeysDesc:
      "បង្កើតសោផ្ទាល់សម្រាប់គេហទំព័រអាពាហ៍ពិពាហ៍ ឬកម្មវិធីរបស់អ្នក ដើម្បីហៅ /v1/check និង /v1/check/batch ដោយផ្ទាល់គ្មានដែនកំណត់។ ប្រព័ន្ធរក្សាទុកតែកូដ SHA-256 hash ប៉ុណ្ណោះ។",
    newKeyLabel: "ឈ្មោះសោ API",
    newKeyPlaceholder: "ឧ. គេហទំព័រអាពាហ៍ពិពាហ៍",
    createKey: "បង្កើតសោ",
    creatingKey: "កំពុងបង្កើត…",
    newKeyBannerTitle: "សូមចម្លងសោ API ថ្មីរបស់អ្នកឥឡូវនេះ",
    newKeyBannerBody:
      "ដើម្បីសុវត្ថិភាព សោនេះបង្ហាញតែម្តងគត់ហើយមិនរក្សាទុកជាអក្សរដើមទេ។ សូមដាក់វាក្នុង server backend របស់គេហទំព័រអ្នក (កុំដាក់ក្នុងកូដ browser)។",
    copyKey: "ចម្លងសោ",
    copiedKey: "បានចម្លង ✓",
    dismiss: "បិទ",
    envKeyActive: "សោ API_KEY នៅលើម៉ាស៊ីនមេ (Hugging Face Space) ក៏កំពុងដំណើរការដែរ។",
    noApiKeysYet: "មិនទាន់មានសោ API ដែលបង្កើតនៅទីនេះទេ។ បង្កើតមួយខាងលើសម្រាប់គេហទំព័រអាពាហ៍ពិពាហ៍របស់អ្នក។",
    createdLabel: "បានបង្កើត",
    revoke: "ដកសិទ្ធិ",
    revokeConfirm: "ដកសិទ្ធិ?",
    toastKeyCreated: "បានបង្កើតសោ API ថ្មី",
    toastKeyRevoked: "បានដកសិទ្ធិសោ API",
    integrationTitle: "ភ្ជាប់ជាមួយគេហទំព័រអាពាហ៍ពិពាហ៍",
    integrationDesc:
      "ហៅ API របស់ Hugging Face Space ដោយផ្ទាល់ពី backend នៃគេហទំព័រអ្នក — មិនឆ្លងកាត់ Netlify និងគ្មានដែនកំណត់ចំនួនសំណើទេ។",
    snippetSingle: "សារមួយ (/v1/check)",
    snippetBatch: "ច្រើនសារ (/v1/check/batch)",
    copyCode: "ចម្លងកូដ",
  },
};

export function createTranslator(lang) {
  const dict = TRANSLATIONS[lang] ?? TRANSLATIONS.en;
  return (key) => dict[key] ?? TRANSLATIONS.en[key] ?? key;
}

export function languageLabel(code, uiLang) {
  const entry = LANGUAGES[code];
  if (!entry) return code;
  return entry[uiLang] ?? entry.en;
}

export function parseModelLink(version) {
  const raw = String(version || "").trim();
  if (!raw) return { url: null, repo: "", hub: null };
  if (/^kaggle:/i.test(raw)) {
    const cleaned = raw.replace(/^kaggle:/i, "").split("@")[0].trim().replace(/^\/+|\/+$/g, "");
    const parts = cleaned.split("/").filter(Boolean);
    if (parts.length < 2) return { url: null, repo: raw, hub: null };
    const selected = parts.length >= 4 ? parts.slice(0, 4) : parts.slice(0, 2);
    if (!selected.every((part) => /^[A-Za-z0-9_.-]+$/.test(part) && part !== "." && part !== "..")) {
      return { url: null, repo: raw, hub: null };
    }
    return {
      url: `https://www.kaggle.com/models/${selected.join("/")}`,
      repo: `${selected[0]}/${selected[1]}`,
      hub: "kaggle",
    };
  }
  const isModelScope = /^(modelscope|ms):/i.test(raw);
  const cleaned = raw.replace(/^(modelscope|ms|huggingface|hf):/i, "");
  const repo = cleaned.split("@")[0].trim();
  const repoParts = repo.split("/");
  if (
    repoParts.length !== 2 ||
    !repoParts.every((part) => /^[A-Za-z0-9_.-]+$/.test(part) && part !== "." && part !== "..")
  ) {
    return { url: null, repo: raw, hub: null };
  }
  return isModelScope
    ? { url: `https://www.modelscope.ai/models/${repo}`, repo, hub: "modelscope" }
    : { url: `https://huggingface.co/${repo}`, repo, hub: "huggingface" };
}

