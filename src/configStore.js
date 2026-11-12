const { randomUUID } = require('crypto');
const Store = require('electron-store').default || require('electron-store');

const PROFILE_DEFAULTS = {
  printerName: '',
  pdfRotation: false
};

const GLOBAL_DEFAULTS = {
  httpPort: 4444,
  pdfToolPath: '',
  corsOrigins: ['https://handelsleine.komoji.de/'],
  updateFeedUrl: '',
  emailClient: 'outlook',
  outlookPath: ''
};

const DEFAULT_PROFILES = [
  {
    id: 'a4-standard',
    name: 'A4 Standard',
    settings: {}
  },
  {
    id: 'etiketten',
    name: 'Etiketten',
    settings: {
      pdfRotation: true
    }
  }
];

const PROFILE_KEYS = Object.keys(PROFILE_DEFAULTS);
const GLOBAL_KEYS = Object.keys(GLOBAL_DEFAULTS);

const store = new Store({
  name: 'printserver-settings',
  schema: {
    activeProfileId: {
      type: 'string',
      default: ''
    },
    profiles: {
      type: 'array',
      default: []
    },
    httpPort: {
      type: 'number',
      default: GLOBAL_DEFAULTS.httpPort
    },
    pdfToolPath: {
      type: 'string',
      default: GLOBAL_DEFAULTS.pdfToolPath
    },
    corsOrigins: {
      type: 'array',
      items: {
        type: 'string'
      },
      default: GLOBAL_DEFAULTS.corsOrigins
    },
    updateFeedUrl: {
      type: 'string',
      default: GLOBAL_DEFAULTS.updateFeedUrl
    },
    emailClient: {
      type: 'string',
      default: GLOBAL_DEFAULTS.emailClient
    },
    outlookPath: {
      type: 'string',
      default: GLOBAL_DEFAULTS.outlookPath
    }
  }
});

const deepClone = (value) =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

function sanitizeCorsOrigins(value) {
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => String(item || '').trim())
      .filter((item) => item.length > 0);
    if (cleaned.length > 0) {
      return cleaned;
    }
  } else if (typeof value === 'string' && value.trim().length > 0) {
    return [value.trim()];
  }
  return [...GLOBAL_DEFAULTS.corsOrigins];
}

function sanitizeProfileSettings(settings = {}) {
  const sanitized = { ...PROFILE_DEFAULTS };
  if (typeof settings.printerName === 'string') {
    sanitized.printerName = settings.printerName;
  }

  if (typeof settings.pdfRotation === 'boolean') {
    sanitized.pdfRotation = settings.pdfRotation;
  } else if (typeof settings.pdfRotation === 'number') {
    sanitized.pdfRotation = settings.pdfRotation === 90 || settings.pdfRotation === 270;
  }

  return sanitized;
}

function sanitizeGlobalSettings(settings = {}) {
  const sanitized = { ...GLOBAL_DEFAULTS };

  if (typeof settings.httpPort === 'number' && Number.isFinite(settings.httpPort)) {
    const rounded = Math.round(settings.httpPort);
    sanitized.httpPort = Math.min(65535, Math.max(1024, rounded));
  } else if (typeof settings.httpPort === 'string' && settings.httpPort.trim().length) {
    const parsed = Number.parseInt(settings.httpPort, 10);
    if (!Number.isNaN(parsed)) {
      sanitized.httpPort = Math.min(65535, Math.max(1024, parsed));
    }
  }

  if (typeof settings.pdfToolPath === 'string') {
    sanitized.pdfToolPath = settings.pdfToolPath;
  }

  sanitized.corsOrigins = sanitizeCorsOrigins(settings.corsOrigins);

  if (typeof settings.updateFeedUrl === 'string') {
    sanitized.updateFeedUrl = settings.updateFeedUrl;
  }

  sanitized.emailClient = 'outlook';

  if (typeof settings.outlookPath === 'string') {
    sanitized.outlookPath = settings.outlookPath;
  }

  return sanitized;
}

function slugify(value = '') {
  return value
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function generateProfileId(name, existingIds = new Set()) {
  const baseSlug = slugify(name);
  const base =
    baseSlug ||
    `profil-${(typeof randomUUID === 'function' ? randomUUID() : Date.now())
      .toString()
      .slice(0, 8)}`;
  let candidate = base;
  let counter = 1;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}`;
  }
  return candidate;
}

function sanitizeProfile(profile, index, existingIds) {
  if (!profile) {
    return null;
  }

  const name =
    typeof profile.name === 'string' && profile.name.trim().length
      ? profile.name.trim()
      : `Profil ${index + 1}`;
  let id =
    typeof profile.id === 'string' && profile.id.trim().length
      ? profile.id.trim()
      : slugify(name);
  if (!id) {
    id = generateProfileId(`profil-${index + 1}`, existingIds);
  }

  let candidate = id;
  let suffix = 1;
  while (existingIds.has(candidate)) {
    suffix += 1;
    candidate = `${id}-${suffix}`;
  }
  existingIds.add(candidate);

  return {
    id: candidate,
    name,
    settings: sanitizeProfileSettings(profile.settings)
  };
}

function loadLegacyProfileSettings() {
  const raw = store.store || {};
  const legacy = {};
  let found = false;

  ['printerName', 'pdfRotation'].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      legacy[key] = raw[key];
      found = true;
    }
  });

  return {
    hasLegacy: found,
    values: found ? sanitizeProfileSettings(legacy) : null
  };
}

function removeLegacyProfileKeys() {
  const raw = store.store || {};
  ['printerName', 'pdfRotation'].forEach((key) => {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      store.delete(key);
    }
  });
}

function deriveGlobalDefaultsFromProfiles(profiles) {
  const derived = {};
  if (!Array.isArray(profiles)) {
    return derived;
  }

  profiles.forEach((profile) => {
    if (!profile?.settings) {
      return;
    }
    const sanitized = sanitizeGlobalSettings(profile.settings);
    GLOBAL_KEYS.forEach((key) => {
      if (
        typeof sanitized[key] !== 'undefined' &&
        typeof derived[key] === 'undefined' &&
        sanitized[key] !== GLOBAL_DEFAULTS[key]
      ) {
        derived[key] = sanitized[key];
      }
    });
  });

  return derived;
}

function ensureGlobalSettings(existingProfiles) {
  const raw = store.store || {};
  const derived = deriveGlobalDefaultsFromProfiles(existingProfiles);
  GLOBAL_KEYS.forEach((key) => {
    if (
      !Object.prototype.hasOwnProperty.call(raw, key) &&
      typeof derived[key] !== 'undefined'
    ) {
      store.set(key, derived[key]);
    }
  });
}

function ensureProfiles() {
  let profiles = store.get('profiles');
  const { values: legacyValues, hasLegacy } = loadLegacyProfileSettings();

  if (!Array.isArray(profiles) || profiles.length === 0) {
    profiles = DEFAULT_PROFILES.map((profile, index) => {
      const overrides =
        index === 0 && legacyValues
          ? { ...legacyValues, ...profile.settings }
          : profile.settings || {};
      return {
        id: profile.id,
        name: profile.name,
        settings: sanitizeProfileSettings(overrides)
      };
    });
  } else {
    const existingIds = new Set();
    profiles = profiles
      .map((profile, index) => sanitizeProfile(profile, index, existingIds))
      .filter(Boolean);
  }

  if (!profiles.length) {
    profiles = DEFAULT_PROFILES.map((profile) => ({
      id: profile.id,
      name: profile.name,
      settings: sanitizeProfileSettings(profile.settings)
    }));
  }

  store.set('profiles', profiles);
  ensureGlobalSettings(profiles);

  const activeId = store.get('activeProfileId');
  if (!activeId || !profiles.some((profile) => profile.id === activeId)) {
    store.set('activeProfileId', profiles[0]?.id || '');
  }

  if (hasLegacy) {
    removeLegacyProfileKeys();
  }
}

ensureProfiles();

try {
  if (Object.prototype.hasOwnProperty.call(store.store || {}, 'apiToken')) {
    store.delete('apiToken');
  }
} catch {
  // Ein frueher erzeugtes Token bleibt ungenutzt liegen.
}

function getProfiles() {
  return deepClone(store.get('profiles') || []);
}

function getProfileSummaries() {
  return getProfiles().map(({ id, name }) => ({ id, name }));
}

function getProfileById(profileId) {
  if (!profileId) {
    return null;
  }
  const profiles = store.get('profiles') || [];
  return profiles.find((profile) => profile.id === profileId) || null;
}

function getActiveProfileId() {
  return store.get('activeProfileId');
}

function getActiveProfile() {
  const profile = getProfileById(getActiveProfileId());
  if (profile) {
    return deepClone(profile);
  }
  const profiles = getProfiles();
  return profiles[0] ? deepClone(profiles[0]) : null;
}

function setActiveProfileId(profileId) {
  const profiles = store.get('profiles') || [];
  if (!profiles.some((profile) => profile.id === profileId)) {
    throw new Error(`Profil "${profileId}" existiert nicht.`);
  }
  store.set('activeProfileId', profileId);
  return getActiveProfile();
}

function updateProfilesInStore(profiles) {
  store.set('profiles', profiles);
}

function updateProfileSettings(profileId, updates = {}) {
  const profiles = getProfiles();
  const index = profiles.findIndex((profile) => profile.id === profileId);
  if (index === -1) {
    throw new Error(`Profil "${profileId}" wurde nicht gefunden.`);
  }

  const merged = sanitizeProfileSettings({ ...profiles[index].settings, ...updates });
  profiles[index] = {
    ...profiles[index],
    settings: merged
  };
  updateProfilesInStore(profiles);
  return profiles[index];
}

function getProfileSettings(profileId) {
  const profile = getProfileById(profileId);
  if (!profile) {
    return { ...PROFILE_DEFAULTS };
  }
  return deepClone(profile.settings);
}

function getProfileSetting(profileId, key) {
  const profile = getProfileById(profileId);
  if (!profile) {
    const fallback = PROFILE_DEFAULTS[key];
    return Array.isArray(fallback) ? [...fallback] : fallback;
  }
  const value = profile.settings[key];
  return Array.isArray(value) ? [...value] : value;
}

function setProfileSetting(profileId, key, value) {
  if (!PROFILE_KEYS.includes(key)) {
    return store.set(key, value);
  }
  const update = { [key]: value };
  return updateProfileSettings(profileId, update);
}

function createProfile({ name, baseProfileId, settings } = {}) {
  const profiles = getProfiles();
  const existingIds = new Set(profiles.map((profile) => profile.id));
  const safeName = (name || '').trim() || `Profil ${profiles.length + 1}`;
  const id = generateProfileId(safeName, existingIds);

  const baseProfile =
    profiles.find((profile) => profile.id === baseProfileId) ||
    profiles.find((profile) => profile.id === getActiveProfileId());

  const baseSettings = baseProfile ? baseProfile.settings : { ...PROFILE_DEFAULTS };
  const mergedSettings = settings
    ? sanitizeProfileSettings({ ...PROFILE_DEFAULTS, ...settings })
    : sanitizeProfileSettings(baseSettings);

  const newProfile = {
    id,
    name: safeName,
    settings: mergedSettings
  };

  profiles.push(newProfile);
  updateProfilesInStore(profiles);
  store.set('activeProfileId', id);
  return newProfile;
}

function deleteProfile(profileId) {
  if (!profileId) {
    throw new Error('Profil-ID erforderlich.');
  }

  const profiles = getProfiles();
  if (profiles.length <= 1) {
    throw new Error('Mindestens ein Profil muss vorhanden sein.');
  }

  const filtered = profiles.filter((profile) => profile.id !== profileId);
  if (filtered.length === profiles.length) {
    throw new Error(`Profil "${profileId}" wurde nicht gefunden.`);
  }

  updateProfilesInStore(filtered);

  const currentActive = store.get('activeProfileId');
  if (currentActive === profileId) {
    store.set('activeProfileId', filtered[0]?.id || '');
  }

  return filtered[0] || null;
}

const configApi = {
  get(key) {
    if (PROFILE_KEYS.includes(key)) {
      return getProfileSetting(getActiveProfileId(), key);
    }
    return store.get(key);
  },
  set(key, value) {
    if (PROFILE_KEYS.includes(key)) {
      return setProfileSetting(getActiveProfileId(), key, value);
    }
    if (key === 'corsOrigins') {
      return store.set(key, sanitizeCorsOrigins(value));
    }
    if (GLOBAL_KEYS.includes(key)) {
      const payload = sanitizeGlobalSettings({ [key]: value });
      return store.set(key, payload[key]);
    }
    return store.set(key, value);
  },
  getProfiles,
  getProfileSummaries,
  getProfileSettings,
  getActiveProfile,
  getActiveProfileId,
  setActiveProfileId,
  updateProfileSettings,
  createProfile,
  deleteProfile,
  getProfile: (profileId) => deepClone(getProfileById(profileId)),
  DEFAULT_PROFILE_SETTINGS: deepClone(PROFILE_DEFAULTS)
};

module.exports = configApi;
