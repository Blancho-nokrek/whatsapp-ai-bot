import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import express from "express";
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from "@whiskeysockets/baileys";
import { GoogleGenAI } from "@google/genai";
import pino from "pino";
import QRCode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_CLI_MODE = process.argv.includes("--cli");
const PORT = Number(process.env.PORT || 3456);
const STORAGE_ROOT = process.env.WA_BOT_DATA_DIR ? path.resolve(process.env.WA_BOT_DATA_DIR) : __dirname;
const DATA_DIR = path.join(STORAGE_ROOT, "data");
const PROFILE_FILE = path.join(DATA_DIR, "profile.json");
const CONTACTS_FILE = path.join(DATA_DIR, "contacts.json");
const LEARNING_FILE = path.join(DATA_DIR, "learning.json");
const ACCOUNTS_FILE = path.join(DATA_DIR, "accounts.json");
const DAILY_FILE = path.join(DATA_DIR, "daily.json");
const GROUPS_FILE = path.join(DATA_DIR, "groups.json");
const RULES_FILE = path.join(DATA_DIR, "rules.json");
const PERSON_GUIDES_FILE = path.join(DATA_DIR, "personGuides.json");
const BRAIN_MEMORY_FILE = path.join(DATA_DIR, "brainMemory.json");
const PLATFORMS_FILE = path.join(DATA_DIR, "platforms.json");
const LEGACY_AUTH_DIR = path.join(STORAGE_ROOT, "auth_info");
const ACCOUNTS_AUTH_ROOT = path.join(STORAGE_ROOT, "auth_accounts");

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(ACCOUNTS_AUTH_ROOT)) {
  fs.mkdirSync(ACCOUNTS_AUTH_ROOT, { recursive: true });
}
// Migrate existing single-account auth_info into auth_accounts/default so user stays logged in
const defaultAuthDir = path.join(ACCOUNTS_AUTH_ROOT, "default");
if (fs.existsSync(LEGACY_AUTH_DIR) && !fs.existsSync(defaultAuthDir)) {
  try {
    fs.renameSync(LEGACY_AUTH_DIR, defaultAuthDir);
  } catch {
    fs.cpSync(LEGACY_AUTH_DIR, defaultAuthDir, { recursive: true });
  }
}

// --- Persistent Store Helpers ---
const DEFAULT_PROFILE = {
  geminiApiKey: process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "your_gemini_api_key_here"
    ? process.env.GEMINI_API_KEY
    : "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  botEnabled: true,
  replyDelaySec: Math.max(1, Math.round(Number(process.env.REPLY_DELAY_MS || 5000) / 1000)),
  ownerName: (process.env.OWNER_NAME || "").trim(),
  currentStatus: "Free achi, naturally kotha bolte parbo.",
  aboutMe:
    "Ekhane tomar sob information likhe rakho (jemon: tumi ki koro, tomar business/kajer details, thikana, somoy, price list, ba onno ja ja bot-ke jante hobe).",
  speakingStyle:
    "Friendly, polite ar natural Banglish-e short kore continuous kotha bolbe. Real manush-er moto casual tone rakhbe, kotha chalie jabe.",
  missedCallMessage:
    "Sorry, ekhon call-e kotha bolte parbo na. Ja bolar ache please ekhane message/SMS kore bolo, ami ekhanei kotha bolchi.",
  ignoredNumbers: (process.env.IGNORED_NUMBERS || "").trim(),
};

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return Array.isArray(fallback) ? parsed : { ...fallback, ...parsed };
    }
  } catch (err) {
    console.error(`[STORE] Failed reading ${path.basename(filePath)}:`, err.message);
  }
  return structuredClone(fallback);
}

function saveJson(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
  } catch (err) {
    console.error(`[STORE] Failed saving ${path.basename(filePath)}:`, err.message);
  }
}

const DEFAULT_LEARNING = {
  autoUpgradeEnabled: true,
  upgradeCount: 0,
  ownerSamplesStudied: 0,
  lastUpgradedAt: null,
  learnedStyle: "",
  learnedFacts: "",
  pendingOwnerSamples: [], // recent real messages typed by owner on WhatsApp
  upgradeLog: [], // [{ time, note }]
};

const DEFAULT_ACCOUNTS = {
  activeAccountId: "default",
  accounts: [{ id: "default", label: "Main Account", phone: "" }],
};

let profile = loadJson(PROFILE_FILE, DEFAULT_PROFILE);
// contacts: Record<jid, { jid, phone, name, summary, manualNote, muted, lastActive, messageCount, messages: [{ role, text, timestamp }] }>
let contacts = loadJson(CONTACTS_FILE, {});
let learning = loadJson(LEARNING_FILE, DEFAULT_LEARNING);
let accountsState = loadJson(ACCOUNTS_FILE, DEFAULT_ACCOUNTS);
if (!Array.isArray(accountsState.accounts) || !accountsState.accounts.length) {
  accountsState = structuredClone(DEFAULT_ACCOUNTS);
}
let dailyUpdates = loadJson(DAILY_FILE, []);
if (!Array.isArray(dailyUpdates)) dailyUpdates = [];
// groups: Record<groupJid, { jid, name, summary, lastActive, messageCount, pendingForSummary, messages: [{ sender, text, timestamp }] }>
let groups = loadJson(GROUPS_FILE, {});
// customRules: [{ id, when, reply, createdAt }]
let customRules = loadJson(RULES_FILE, []);
if (!Array.isArray(customRules)) customRules = [];
// personGuides: [{ id, personName, phone, relationAndStyle, aiLearnedStyleFromChat, importedFileName, importedLineCount, updatedAt }]
let personGuides = loadJson(PERSON_GUIDES_FILE, []);
if (!Array.isArray(personGuides)) personGuides = [];
// brainMemory: { memoryPoints: [{ id, text, createdAt }], history: [{ time, rawInput }] }
const DEFAULT_BRAIN_MEMORY = { memoryPoints: [], history: [] };
let brainMemory = loadJson(BRAIN_MEMORY_FILE, DEFAULT_BRAIN_MEMORY);
if (!Array.isArray(brainMemory.memoryPoints)) brainMemory.memoryPoints = [];
if (!Array.isArray(brainMemory.history)) brainMemory.history = [];

const DEFAULT_PLATFORMS = {
  messenger: {
    enabled: false,
    pageAccessToken: "",
    verifyToken: "omni_verify_token",
    pollEnabled: true,
    pollIntervalSec: 12,
    pageId: "",
    pageName: "",
  },
  instagram: {
    enabled: false,
    accessToken: "",
    igAccountId: "",
    username: "",
    pollEnabled: true,
    pollIntervalSec: 15,
  },
  x: {
    enabled: false,
    userAccessToken: "",
    selfUserId: "",
    username: "",
    pollIntervalSec: 20,
  },
  imo: {
    enabled: true,
    mode: "bridge",
  },
  telegram: {
    enabled: false,
    botToken: "",
    botUsername: "",
  },
  bridge: {
    enabled: true,
    secretKey: "",
  },
};

function loadPlatformsConfig() {
  const raw = loadJson(PLATFORMS_FILE, DEFAULT_PLATFORMS);
  return {
    messenger: { ...DEFAULT_PLATFORMS.messenger, ...(raw.messenger || {}) },
    instagram: { ...DEFAULT_PLATFORMS.instagram, ...(raw.instagram || {}) },
    x: { ...DEFAULT_PLATFORMS.x, ...(raw.x || {}) },
    imo: { ...DEFAULT_PLATFORMS.imo, ...(raw.imo || {}) },
    telegram: { ...DEFAULT_PLATFORMS.telegram, ...(raw.telegram || {}) },
    bridge: { ...DEFAULT_PLATFORMS.bridge, ...(raw.bridge || {}) },
  };
}

let platformsConfig = loadPlatformsConfig();

// Ensure initial files exist
if (!fs.existsSync(PROFILE_FILE)) saveJson(PROFILE_FILE, profile);
if (!fs.existsSync(CONTACTS_FILE)) saveJson(CONTACTS_FILE, contacts);
if (!fs.existsSync(LEARNING_FILE)) saveJson(LEARNING_FILE, learning);
if (!fs.existsSync(ACCOUNTS_FILE)) saveJson(ACCOUNTS_FILE, accountsState);
if (!fs.existsSync(DAILY_FILE)) saveJson(DAILY_FILE, dailyUpdates);
if (!fs.existsSync(GROUPS_FILE)) saveJson(GROUPS_FILE, groups);
if (!fs.existsSync(RULES_FILE)) saveJson(RULES_FILE, customRules);
if (!fs.existsSync(PERSON_GUIDES_FILE)) saveJson(PERSON_GUIDES_FILE, personGuides);
if (!fs.existsSync(BRAIN_MEMORY_FILE)) saveJson(BRAIN_MEMORY_FILE, brainMemory);
if (!fs.existsSync(PLATFORMS_FILE)) saveJson(PLATFORMS_FILE, platformsConfig);

function getActiveAccount() {
  return (
    accountsState.accounts.find((a) => a.id === accountsState.activeAccountId) ||
    accountsState.accounts[0]
  );
}

function getAccountAuthDir(accountId) {
  const safeId = String(accountId || "default").replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(ACCOUNTS_AUTH_ROOT, safeId || "default");
}

// --- Runtime State ---
let waSock = null;
let socketGeneration = 0;
let reconnectTimer = null;
let isReconnecting = false;
let connectionStatus = "starting"; // starting | qr | open | close | logged_out
let latestQrDataUrl = null;
let connectedPhone = "";
let recentLogs = [];
const conversationMap = new Map();
const pendingReplies = new Map();
const activeCalls = new Map(); // callId -> { from, accepted, replied }
const missedCallTracker = new Map(); // callerJid -> { count, lastCallAt }
const MISSED_CALL_WINDOW_MS = 2 * 60 * 60 * 1000; // reset count after 2 hours of no calls
const sentMessageStore = new Map(); // msgId -> proto.IMessage (for Baileys retry receipts)
const groupSummaryTimers = new Map(); // groupJid -> timeout
const groupNameFetched = new Set(); // groupJids whose subject was already fetched this session
const BOT_START_EPOCH_SEC = Math.floor(Date.now() / 1000);

process.on("unhandledRejection", (err) => {
  pushLog("error", `Unhandled rejection: ${err?.message || err}`);
});

process.on("uncaughtException", (err) => {
  pushLog("error", `Uncaught exception: ${err?.message || err}`);
});

function pushLog(level, text) {
  const entry = {
    time: new Date().toLocaleTimeString(),
    level,
    text,
  };
  recentLogs.unshift(entry);
  if (recentLogs.length > 60) recentLogs.pop();
  console.log(`[${level.toUpperCase()}] ${text}`);
}

function getActiveApiKey() {
  if (profile.geminiApiKey && profile.geminiApiKey !== "your_gemini_api_key_here") {
    return profile.geminiApiKey.trim();
  }
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "your_gemini_api_key_here") {
    return process.env.GEMINI_API_KEY.trim();
  }
  return "";
}

function getIgnoredSet() {
  return new Set(
    (profile.ignoredNumbers || "")
      .split(",")
      .map((n) => n.replace(/\D/g, "").trim())
      .filter(Boolean)
  );
}

function shouldIgnoreJid(jid) {
  if (!jid) return true;
  // Strictly skip groups, status updates, newsletters/channels, broadcasts
  if (jid.endsWith("@g.us")) return true;
  if (jid === "status@broadcast") return true;
  if (jid.endsWith("@newsletter")) return true;
  if (jid.endsWith("@broadcast")) return true;

  const numberPart = jid.split("@")[0].replace(/\D/g, "");
  if (getIgnoredSet().has(numberPart)) return true;

  return false;
}

function extractMessageText(message) {
  if (!message) return "";
  const inner =
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.viewOnceMessageV2Extension?.message ||
    message.documentWithCaptionMessage?.message ||
    message.editedMessage?.message ||
    message.protocolMessage?.editedMessage ||
    message;

  if (inner.conversation) return inner.conversation.trim();
  if (inner.extendedTextMessage?.text) return inner.extendedTextMessage.text.trim();
  if (inner.imageMessage?.caption) return `[Image] ${inner.imageMessage.caption.trim()}`;
  if (inner.videoMessage?.caption) return `[Video] ${inner.videoMessage.caption.trim()}`;
  if (inner.documentMessage?.caption) return `[Document] ${inner.documentMessage.caption.trim()}`;
  if (inner.audioMessage) return "[Voice/Audio message pathiyeche]";
  if (inner.imageMessage) return "[Chobi pathiyeche]";
  if (inner.videoMessage) return "[Video pathiyeche]";
  if (inner.stickerMessage) return "[Sticker pathiyeche]";
  return "";
}

function findPersonGuide(contact) {
  if (!personGuides.length || !contact) return null;
  const contactDigits = String(contact.phone || "").replace(/\D/g, "");
  const contactNameLower = String(contact.name || "").toLowerCase().trim();

  for (const g of personGuides) {
    const gDigits = String(g.phone || "").replace(/\D/g, "");
    if (gDigits.length >= 8 && contactDigits.length >= 8) {
      if (contactDigits.endsWith(gDigits.slice(-8)) || gDigits.endsWith(contactDigits.slice(-8))) {
        return g;
      }
    }
    const gNameLower = String(g.personName || "").toLowerCase().trim();
    if (gNameLower && contactNameLower) {
      if (contactNameLower.includes(gNameLower) || gNameLower.includes(contactNameLower)) {
        return g;
      }
    }
  }
  return null;
}

async function analyzeImportedChat(personName, relationAndStyle, chatText) {
  const apiKey = getActiveApiKey();
  if (!apiKey || !chatText.trim()) return "";

  const ai = new GoogleGenAI({ apiKey });
  const model = profile.geminiModel || "gemini-3.5-flash-lite";
  const ownerName = profile.ownerName || "the owner";

  // Keep the most recent ~18,000 chars of the exported WhatsApp chat so it reflects current style
  const trimmedChat = chatText.length > 18000 ? chatText.slice(-18000) : chatText;

  const prompt = `Owner Name: ${ownerName}
Target Person: ${personName}
Owner's Manual Note about ${personName}: ${relationAndStyle || "(None)"}

EXPORTED WHATSAPP CHAT HISTORY WITH ${personName}:
${trimmedChat}

Task: Analyze this exported WhatsApp conversation carefully and write a concise, practical guide (in Banglish/Bengali, 5-8 short lines, plain text, no markdown) describing:
1. Relationship between ${ownerName} and ${personName}.
2. Exact respect level & pronouns used (tui / tumi / apni) and any nicknames.
3. Exact language & texting style (Bangla/Banglish/English, short vs long replies, common words, slang, emojis, humor).
4. Important shared context, topics, or facts to remember when chatting with ${personName}.`;

  const res = await ai.interactions.create({
    model,
    input: prompt,
    system_instruction:
      "You analyze exported WhatsApp chat logs to create an accurate persona & relationship guide so an AI assistant can imitate how the owner talks to this specific person. Plain text only, no markdown.",
    store: false,
  });

  return (res.output_text || "").trim();
}

function detectMessageLanguage(text) {
  const clean = String(text || "").trim();
  // 1. Contains Bengali Unicode script (বাংলা) -> reply strictly in বাংলা
  if (/[\u0980-\u09FF]/.test(clean)) {
    return {
      code: "bangla",
      rule: "MANDATORY LANGUAGE FOR THIS REPLY: Pure Bengali script (বাংলা) ONLY! The person wrote in বাংলা, so you MUST reply strictly in natural বাংলা script (NEVER Banglish, NEVER English).",
    };
  }

  // 2. Check common Banglish markers vs English
  const banglishPattern =
    /\b(ami|tmi|tumi|apni|tui|tor|tomar|apnar|ki|kemon|kothay|kothai|korcho|korso|korsi|achi|asi|ache|ase|nai|nei|na|ha|hya|ji|bhai|vai|dost|bondhu|bolo|bol|bhalo|valo|khabo|kheyechi|barite|bashay|ekhon|akhon|pore|kal|ajke|taka|kaje|kaj|ghum|call|sms|koro|korbo|jabo|asbo|hobe|hoyeche|hoise|keno|kobe|kar|sathe|amar|amake|tomake|kintu|ar|tobe|thik|accha|atcha|oi|re|naa|haa)\b/i;

  if (banglishPattern.test(clean)) {
    return {
      code: "banglish",
      rule: "MANDATORY LANGUAGE FOR THIS REPLY: Natural Banglish (Bengali written in English/Latin letters) ONLY! The person wrote in Banglish, so you MUST reply strictly in natural Banglish (NEVER Bengali Unicode script, NEVER pure English).",
    };
  }

  // 3. Otherwise pure English (or let model mirror if ambiguous)
  return {
    code: "english",
    rule: "MANDATORY LANGUAGE FOR THIS REPLY: Natural English ONLY (unless the message is clearly Banglish slang, in which case reply in Banglish). Mirror the exact language the person just used — NEVER switch to a different language.",
  };
}

function buildReplySystemInstruction(contact, incomingText = "") {
  const ownerName = profile.ownerName ? profile.ownerName : "the user";
  const personGuide = findPersonGuide(contact);
  const langMatch = detectMessageLanguage(incomingText);
  const isFunMode = Boolean(contact.funMode || personGuide?.funMode);
  const toneModeRule = isFunMode
    ? "CONVERSATION MODE FOR THIS PERSON: MOJA / FRIENDLY MODE (Selected by owner) — You can joke, be playful, funny, and casual like a close friend, matching their vibe naturally."
    : "CONVERSATION MODE FOR THIS PERSON: STRICT FORMAL & POLITE MODE (HIGHEST PRIORITY — OVERRIDES EVERYTHING ELSE). ZERO joking, ZERO teasing, ZERO sarcasm, ZERO slang, ZERO 'tui/tor/tuio', ZERO laughing/playful emojis (no 😂🤣😜😅). Always speak calmly, seriously, respectfully, and politely using 'tumi' (তুমি) by default (and 'apni' / আপনি ONLY for Sir/Teacher/Madam). Politely ask helpful questions to understand the details of what they are talking about.";

  const styleBlock = isFunMode
    ? `OWNER'S SPEAKING STYLE (IMITATE THIS CLOSELY):
${profile.speakingStyle || "Friendly, natural, short Banglish."}
${learning.learnedStyle ? `\nSELF-LEARNED OWNER STYLE (from owner's real WhatsApp chats):\n${learning.learnedStyle}` : ""}`
    : `SPEAKING STYLE FOR THIS PERSON (STRICTLY FORMAL):
Calm, polite, respectful, and serious. No jokes, no teasing, no casual slang, no 'tui/tor'. Use polite 'tumi' (তুমি) for everyone, and 'apni' (আপনি) only for Sir/Teacher/Madam.`;

  const personGuideBlock = personGuide
    ? `\nSPECIFIC PERSON GUIDE FOR ${contact.name} (HIGHEST PRIORITY — FOLLOW THIS EXACT RELATIONSHIP & TONE FOR THIS PERSON):
- Person: ${personGuide.personName}
- Owner's Instructions: ${personGuide.relationAndStyle || "(Follow imported chat style)"}
${personGuide.aiLearnedStyleFromChat ? `- Learned from past WhatsApp chat with ${personGuide.personName}:\n${personGuide.aiLearnedStyleFromChat}` : ""}\n`
    : "";

  const contactMemory = [
    contact.summary ? `Conversation summary with ${contact.name}: ${contact.summary}` : "",
    contact.manualNote ? `Owner's personal note about ${contact.name}: ${contact.manualNote}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const recentHistory = (contact.messages || [])
    .slice(-12)
    .map((m) => `${m.role === "bot" ? ownerName : contact.name}: ${m.text}`)
    .join("\n");

  const platformLabels = {
    whatsapp: "WhatsApp",
    messenger: "Facebook Messenger",
    instagram: "Instagram DM",
    x: "X (Twitter) DM",
    imo: "Imo Messenger",
    telegram: "Telegram",
    sms: "SMS",
  };
  const platformLabel = platformLabels[contact.platform || "whatsapp"] || "Messaging App";

  return `You are chatting on ${platformLabel} AS ${ownerName} (in first person, as if ${ownerName} is texting live).

OWNER'S INFORMATION & KNOWLEDGE BASE:
${profile.aboutMe || "(No custom info provided yet)"}

OWNER'S CURRENT STATUS / UPDATE:
${profile.currentStatus || "Free achi, naturally kotha bolte parbo."}

OWNER'S DAILY LOG / TODAY'S UPDATES (what owner ate, where they are, what they are doing today):
${dailyUpdates.length ? dailyUpdates.map((item, idx) => `${idx + 1}. ${item.text}`).join("\n") : "(No daily updates added yet)"}

OWNER'S CORE MEMORY & DIRECT INSTRUCTIONS (ALWAYS REMEMBER & OBEY THESE):
${brainMemory.memoryPoints.length ? brainMemory.memoryPoints.map((m, idx) => `${idx + 1}. ${m.text}`).join("\n") : "(No direct memory instructions added yet)"}

OWNER'S CUSTOM TEACHING RULES (FOLLOW THESE STRICTLY WHENEVER THE SITUATION MATCHES):
${customRules.length ? customRules.map((r, idx) => `${idx + 1}. WHEN: ${r.when} => REPLY/SAY: ${r.reply}`).join("\n") : "(No custom rules taught yet)"}

${styleBlock}
${learning.learnedFacts ? `\nSELF-LEARNED FACTS & UPDATES:\n${learning.learnedFacts}` : ""}

CONTACT CONTEXT:
Name: ${contact.name} (${contact.phone})
${contactMemory || "Ongoing personal chat."}
${personGuideBlock}
RECENT CHAT HISTORY:
${recentHistory || "(Start of conversation)"}

STRICT RULES (CRITICAL — SOUND 100% LIKE A REAL HUMAN, NEVER LIKE AN AI):
- ${langMatch.rule}
- MIRROR THE OTHER PERSON'S LANGUAGE & STYLE EXACTLY:
  * Bangla (বাংলা) message → reply ONLY in natural Bangla (বাংলা).
  * English message → reply ONLY in natural English.
  * Banglish message → reply ONLY in natural Banglish.
  * Never let any default Banglish instruction override this — ALWAYS match the language of the incoming message!
- ULTRA-SHORT & ONLY WHAT IS NEEDED: Reply with ONLY the necessary answer — usually 3 to 15 words (1 short natural sentence max, like real WhatsApp texting). Never write long paragraphs, never over-explain, never repeat what the other person just said.
- ZERO AI / ROBOTIC PHRASES: NEVER sound like ChatGPT or an AI assistant. Forbidden robotic habits: no "Oboshshoi", no "Ami bujhte parchi", no "Asha kori tumi bhalo acho", no "Ami tomar shahajjo korte pari", no "Bistarito janao", no overly dramatic sympathy speeches, no formal essay grammar. Text like a real person casually typing on their phone.
- THINK AND DECIDE INDEPENDENTLY like a real human.
- ${toneModeRule}
- Keep the conversation natural and continuous — don't brush them off with "busy achi" unless Current Status says busy.
- BE NATURALLY CURIOUS (WITHOUT BEING PUSHY): If they mention something interesting or incomplete (a plan, issue, place, event), you may add ONE very short casual follow-up question (2-6 words) ONLY when it feels natural, in the SAME language they used.
- If the person asks to call or says they want to make a phone/voice/video call (e.g., "call dei?", "phone korbo?", "can I call?"), briefly decline in their SAME language/tone and ask them to text instead.
- Use the owner's Core Memory, Information, Daily Updates, and Teaching Rules accurately.
- NEVER invent fake facts, prices, dates, or promises not in the owner's memory/info.
- Plain WhatsApp text only — NO markdown (no **bold**, no bullet points, no quotes around your reply).
${!isFunMode ? "- FINAL CHECK BEFORE REPLYING: (1) Exact same language as incoming message (বাংলা / English / Banglish)? (2) Very short & human-sounding? (3) ZERO jokes, ZERO teasing, ZERO 'tui/tor', ZERO laughing emojis? Use polite 'tumi' (or 'apni' ONLY for Sir/Teacher)." : "- FINAL CHECK BEFORE REPLYING: (1) Exact same language as incoming message (বাংলা / English / Banglish)? (2) Very short, natural, human-like, only what is needed?"}`;
}

async function generateBanglishReply(contact, combinedText) {
  const apiKey = getActiveApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY set kora hoyni! Dashboard > My Info & Settings e key boshao.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const model = profile.geminiModel || "gemini-3.5-flash-lite";
  const systemInstruction = buildReplySystemInstruction(contact, combinedText);
  const previousId = conversationMap.get(contact.jid);

  try {
    const response = await ai.interactions.create({
      model,
      input: combinedText,
      system_instruction: systemInstruction,
      ...(previousId ? { previous_interaction_id: previousId } : {}),
    });
    if (response.id) conversationMap.set(contact.jid, response.id);
    return (response.output_text || "").trim();
  } catch (err) {
    if (previousId) {
      conversationMap.delete(contact.jid);
      const retry = await ai.interactions.create({
        model,
        input: combinedText,
        system_instruction: systemInstruction,
      });
      if (retry.id) conversationMap.set(contact.jid, retry.id);
      return (retry.output_text || "").trim();
    }
    throw err;
  }
}

const SESSION_GAP_MS = 20 * 60 * 1000; // 20 min gap starts a new conversation session

function formatTime12(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
}

function formatDateShort(iso) {
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

function recordMessageInSession(entity, msgEntry) {
  if (!Array.isArray(entity.sessions)) entity.sessions = [];
  const nowIso = msgEntry.timestamp || new Date().toISOString();
  const nowMs = new Date(nowIso).getTime();

  let current = entity.sessions[entity.sessions.length - 1];
  const lastEndMs = current ? new Date(current.endTime).getTime() : 0;

  if (!current || nowMs - lastEndMs > SESSION_GAP_MS) {
    current = {
      id: `s_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
      date: formatDateShort(nowIso),
      startTime: nowIso,
      endTime: nowIso,
      startLabel: formatTime12(nowIso),
      endLabel: formatTime12(nowIso),
      messageCount: 0,
      summary: "",
      messages: [],
    };
    entity.sessions.push(current);
    if (entity.sessions.length > 40) {
      entity.sessions = entity.sessions.slice(-40);
    }
  }

  current.endTime = nowIso;
  current.endLabel = formatTime12(nowIso);
  current.messageCount = (current.messageCount || 0) + 1;
  current.messages.push(msgEntry);
  if (current.messages.length > 30) {
    current.messages = current.messages.slice(-30);
  }
  return current;
}

async function updateContactSummary(contact, incomingText, botReply) {
  const apiKey = getActiveApiKey();
  if (!apiKey) return;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = profile.geminiModel || "gemini-3.5-flash-lite";
    const activeSession = Array.isArray(contact.sessions) && contact.sessions.length
      ? contact.sessions[contact.sessions.length - 1]
      : null;

    const sessionMsgs = activeSession
      ? activeSession.messages
          .slice(-16)
          .map((m) => `- ${m.role === "bot" ? "Bot" : m.role === "owner" ? "Owner" : contact.name}: ${m.text}`)
          .join("\n")
      : `- ${contact.name}: ${incomingText}\n- Bot: ${botReply}`;

    const timeRange = activeSession ? `${activeSession.date} (${activeSession.startLabel} - ${activeSession.endLabel})` : "Today";

    const prompt = `Contact Name: ${contact.name} (${contact.phone})
Session Time: ${timeRange}
Previous Session Summary: ${activeSession?.summary || "None yet"}

Messages in this session:
${sessionMsgs}

Task: Write a clear, detailed summary in natural **Bengali script (বাংলা)** (3-5 sentences) of what was talked about during this session (${timeRange}). Make sure to include ALL specific details learned from the chat: exact topic/issue, names, places, dates/times, amounts/numbers, how the person is feeling, what they want or planned, and any next steps. Plain text only (no markdown).`;

    const res = await ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        "You maintain thorough, accurate, detail-rich time-segmented personal CRM summaries written strictly in Bengali script (বাংলা) for WhatsApp contacts. Never omit concrete facts, dates, places, names, or requests. No markdown.",
      store: false,
    });

    const newSummary = (res.output_text || "").trim();
    if (newSummary) {
      if (activeSession) {
        activeSession.summary = newSummary;
      }
      contact.summary = newSummary;
      saveJson(CONTACTS_FILE, contacts);
    }
  } catch (err) {
    pushLog("warn", `Summary update hoyni (${contact.name}): ${err?.message || err}`);
  }
}

function getOrCreateGroup(jid, platform = "whatsapp", groupName = "") {
  if (!groups[jid]) {
    groups[jid] = {
      jid,
      platform,
      name: groupName || jid.split("@")[0],
      summary: "",
      lastActive: new Date().toISOString(),
      messageCount: 0,
      pendingForSummary: 0,
      messages: [],
    };
  } else {
    if (!groups[jid].platform) groups[jid].platform = platform;
    if (groupName && groups[jid].name === jid) groups[jid].name = groupName;
  }
  return groups[jid];
}

async function resolveGroupName(sock, jid) {
  if (groupNameFetched.has(jid)) return;
  groupNameFetched.add(jid);
  try {
    const meta = await sock.groupMetadata(jid);
    if (meta?.subject && groups[jid]) {
      groups[jid].name = meta.subject;
      saveJson(GROUPS_FILE, groups);
    }
  } catch {
    groupNameFetched.delete(jid);
  }
}

async function summarizeGroup(jid) {
  const group = groups[jid];
  if (!group || !group.messages.length) return { ok: false, error: "Ei group-e kono message nei ekhono." };
  const apiKey = getActiveApiKey();
  if (!apiKey) return { ok: false, error: "GEMINI_API_KEY set kora hoyni." };

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = profile.geminiModel || "gemini-3.5-flash-lite";
    const activeSession = Array.isArray(group.sessions) && group.sessions.length
      ? group.sessions[group.sessions.length - 1]
      : null;

    const sourceMsgs = activeSession && activeSession.messages.length ? activeSession.messages : group.messages;
    const recentMsgs = sourceMsgs
      .slice(-30)
      .map((m) => `- ${m.sender}: ${m.text}`)
      .join("\n");

    const timeRange = activeSession ? `${activeSession.date} (${activeSession.startLabel} - ${activeSession.endLabel})` : "Today";

    const prompt = `WhatsApp Group Name: ${group.name}
Session Time: ${timeRange}
Previous Session Summary: ${activeSession?.summary || "None yet"}

Group Messages in this session:
${recentMsgs}

Task: Write a clear, detailed summary in natural **Bengali script (বাংলা)** (4-6 sentences) of what people discussed during ${timeRange}. Include ALL key details: who brought up what topic, exact dates/times, places, decisions, plans, amounts, or announcements. Plain text only (no markdown).`;

    const res = await ai.interactions.create({
      model,
      input: prompt,
      system_instruction:
        "You summarize WhatsApp group chat sessions clearly with all important details strictly in Bengali script (বাংলা) for the user. Never use markdown.",
      store: false,
    });

    const newSummary = (res.output_text || "").trim();
    if (newSummary) {
      if (activeSession) {
        activeSession.summary = newSummary;
      }
      group.summary = newSummary;
      group.pendingForSummary = 0;
      saveJson(GROUPS_FILE, groups);
      pushLog("info", `[GROUP SUMMARY] "${group.name}" (${timeRange}) summary updated.`);
      return { ok: true, group };
    }
    return { ok: false, error: "Empty summary returned." };
  } catch (err) {
    pushLog("warn", `Group summary error (${group.name}): ${err?.message || err}`);
    return { ok: false, error: err?.message || String(err) };
  }
}

function scheduleGroupSummary(jid) {
  const group = groups[jid];
  if (!group) return;
  if (groupSummaryTimers.has(jid)) {
    clearTimeout(groupSummaryTimers.get(jid));
  }
  // Summarize quickly after 15s of quiet or immediately if 5+ new messages piled up
  const delay = group.pendingForSummary >= 5 ? 1000 : 15000;
  const t = setTimeout(() => {
    groupSummaryTimers.delete(jid);
    summarizeGroup(jid);
  }, delay);
  groupSummaryTimers.set(jid, t);
}

let isUpgrading = false;

async function runSelfUpgrade(reason = "Auto-learning") {
  if (isUpgrading) return { ok: false, error: "Upgrade already running..." };
  const apiKey = getActiveApiKey();
  if (!apiKey) return { ok: false, error: "GEMINI_API_KEY set kora hoyni." };

  const samples = learning.pendingOwnerSamples || [];
  const recentContacts = Object.values(contacts)
    .sort((a, b) => new Date(b.lastActive || 0) - new Date(a.lastActive || 0))
    .slice(0, 8);

  if (!samples.length && !recentContacts.length) {
    return { ok: false, error: "Notun kono chat ba owner message nei ekhono learn korar jonno." };
  }

  isUpgrading = true;
  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = profile.geminiModel || "gemini-3.5-flash-lite";

    const ownerTextBlock = samples.length
      ? samples.map((s) => `- "${s}"`).join("\n")
      : "(No new manual owner messages yet)";

    const chatBlock = recentContacts
      .map((c) => {
        const tail = (c.messages || [])
          .slice(-6)
          .map((m) => `  ${m.role === "owner" ? "OWNER" : m.role === "bot" ? "BOT" : c.name}: ${m.text}`)
          .join("\n");
        return `Contact ${c.name} (Summary: ${c.summary || "none"}):\n${tail}`;
      })
      .join("\n\n");

    const prompt = `You are upgrading a personal WhatsApp AI assistant so it speaks more like the owner and remembers important facts.

CURRENT LEARNED STYLE:
${learning.learnedStyle || "(None yet)"}

CURRENT LEARNED FACTS:
${learning.learnedFacts || "(None yet)"}

NEW REAL MESSAGES WRITTEN BY THE OWNER ON WHATSAPP:
${ownerTextBlock}

RECENT PERSONAL CONVERSATIONS:
${chatBlock}

Return ONLY valid JSON (no markdown fences) with these 3 string fields:
{
  "learnedStyle": "Concise Banglish/English notes on the owner's exact texting style, favorite words, tone, length, and habits.",
  "learnedFacts": "Concise bullet-like lines of new real facts/updates about the owner learned from chats (keep existing accurate facts, remove contradictions).",
  "upgradeNote": "1 short Banglish sentence summarizing what the AI just learned/upgraded."
}`;

    const res = await ai.interactions.create({
      model,
      input: prompt,
      system_instruction: "Output strict raw JSON only with keys learnedStyle, learnedFacts, upgradeNote.",
      store: false,
    });

    const raw = (res.output_text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(raw);

    if (typeof parsed.learnedStyle === "string" && parsed.learnedStyle.trim()) {
      learning.learnedStyle = parsed.learnedStyle.trim();
    }
    if (typeof parsed.learnedFacts === "string" && parsed.learnedFacts.trim()) {
      learning.learnedFacts = parsed.learnedFacts.trim();
    }

    learning.upgradeCount = (learning.upgradeCount || 0) + 1;
    learning.ownerSamplesStudied = (learning.ownerSamplesStudied || 0) + samples.length;
    learning.pendingOwnerSamples = [];
    learning.lastUpgradedAt = new Date().toISOString();

    const note = parsed.upgradeNote || `Self-upgrade #${learning.upgradeCount} complete (${reason}).`;
    learning.upgradeLog = [{ time: new Date().toLocaleTimeString(), note }, ...(learning.upgradeLog || [])].slice(0, 30);
    saveJson(LEARNING_FILE, learning);

    pushLog("success", `[SELF-UPGRADE #${learning.upgradeCount}] ${note}`);
    return { ok: true, learning };
  } catch (err) {
    pushLog("warn", `Self-upgrade error: ${err?.message || err}`);
    return { ok: false, error: err?.message || String(err) };
  } finally {
    isUpgrading = false;
  }
}

function normalizePlatformName(raw = "", pkg = "") {
  const p = String(raw || "").toLowerCase().trim();
  const appPkg = String(pkg || "").toLowerCase().trim();

  if (p === "whatsapp" || p === "wa" || appPkg.includes("com.whatsapp")) return "whatsapp";
  if (p === "messenger" || p === "fb" || p === "facebook" || appPkg.includes("com.facebook.orca") || appPkg.includes("com.facebook.mlite")) return "messenger";
  if (p === "instagram" || p === "ig" || p === "insta" || appPkg.includes("com.instagram")) return "instagram";
  if (p === "x" || p === "twitter" || appPkg.includes("com.twitter") || appPkg.includes("com.x.")) return "x";
  if (p === "imo" || p === "emo" || appPkg.includes("com.imo.")) return "imo";
  if (p === "telegram" || p === "tg" || appPkg.includes("org.telegram")) return "telegram";
  if (p === "sms" || appPkg.includes("messaging") || appPkg.includes("mms")) return "sms";
  return p || "messenger";
}

function getOrCreateContact(jid, pushName, platform = "whatsapp") {
  const cleanHandle = jid.includes(":") ? jid.split(":").slice(1).join(":") : jid.split("@")[0];
  if (!contacts[jid]) {
    contacts[jid] = {
      jid,
      platform,
      phone: cleanHandle,
      name: pushName || cleanHandle,
      summary: "",
      manualNote: "",
      muted: false,
      funMode: false,
      lastActive: new Date().toISOString(),
      messageCount: 0,
      messages: [],
    };
  } else {
    if (!contacts[jid].platform) contacts[jid].platform = platform;
    if (pushName && pushName !== contacts[jid].name) {
      contacts[jid].name = pushName;
    }
  }
  return contacts[jid];
}

function appendContactMessage(contact, role, text) {
  const entry = {
    role,
    text,
    timestamp: new Date().toISOString(),
  };
  contact.messages.push(entry);
  if (contact.messages.length > 80) {
    contact.messages = contact.messages.slice(-80);
  }
  recordMessageInSession(contact, entry);
  contact.lastActive = entry.timestamp;
  contact.messageCount = (contact.messageCount || 0) + 1;
  saveJson(CONTACTS_FILE, contacts);
}

// --- WhatsApp Socket ---
function stopCurrentSocket() {
  socketGeneration += 1;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  isReconnecting = false;
  if (waSock) {
    try {
      waSock.ev.removeAllListeners();
      waSock.end(undefined);
    } catch {}
    waSock = null;
  }
}

async function startWhatsApp() {
  if (isReconnecting) return;
  isReconnecting = true;
  const myGen = ++socketGeneration;
  const activeAcc = getActiveAccount();
  const authDir = getAccountAuthDir(activeAcc.id);

  connectionStatus = "starting";
  latestQrDataUrl = null;
  connectedPhone = "";

  try {
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    const { version } = await fetchLatestBaileysVersion();

    if (myGen !== socketGeneration) {
      isReconnecting = false;
      return;
    }

    const createSocket = makeWASocket.default || makeWASocket;
    const sock = createSocket({
      version,
      auth: state,
      logger: pino({ level: "silent" }),
      printQRInTerminal: false,
      browser: ["WhatsApp AI Studio", "Chrome", "120.0.0"],
      syncFullHistory: false,
      keepAliveIntervalMs: 25000,
      getMessage: async (key) => {
        return key?.id ? sentMessageStore.get(key.id) : undefined;
      },
    });

    waSock = sock;
    isReconnecting = false;
    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("connection.update", async (update) => {
      if (myGen !== socketGeneration) return;
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        connectionStatus = "qr";
        try {
          latestQrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
        } catch {
          latestQrDataUrl = null;
        }
        pushLog("info", `[${activeAcc.label}] QR Code ready! Dashboard theke scan koro.`);
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === "open") {
        connectionStatus = "open";
        latestQrDataUrl = null;
        connectedPhone = sock.user?.id ? sock.user.id.split(":")[0] : "";
        if (connectedPhone && activeAcc.phone !== connectedPhone) {
          activeAcc.phone = connectedPhone;
          saveJson(ACCOUNTS_FILE, accountsState);
        }
        pushLog("success", `[${activeAcc.label}] WhatsApp connected! (+${connectedPhone || "Ready"}) — Groups ignored.`);
      }

      if (connection === "close") {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
        connectionStatus = shouldReconnect ? "close" : "logged_out";
        latestQrDataUrl = null;
        connectedPhone = "";
        pushLog(
          "warn",
          shouldReconnect
            ? `[${activeAcc.label}] Disconnected (code ${statusCode ?? "?"}). 5s por abar connect korchi...`
            : `[${activeAcc.label}] Logged out! Accounts & API tab theke abar Login koro.`
        );
        if (shouldReconnect) {
          reconnectTimer = setTimeout(startWhatsApp, 5000);
        }
      }
    });

  sock.ev.on("call", async (callEvents) => {
    for (const call of callEvents) {
      if (!call?.id || !call?.from) continue;
      if (call.isGroup || shouldIgnoreJid(call.from)) continue;

      if (call.status === "offer") {
        activeCalls.set(call.id, { from: call.from, accepted: false, replied: false });
        const contact = getOrCreateContact(call.from);
        pushLog("incoming", `${contact.name} WhatsApp call dicche (bot call dhorbe na)...`);
        continue;
      }

      const tracked = activeCalls.get(call.id) || { from: call.from, accepted: false, replied: false };

      if (call.status === "accept") {
        tracked.accepted = true;
        activeCalls.set(call.id, tracked);
        // Reset missed call streak since call was answered
        missedCallTracker.delete(call.from);
        continue;
      }

      // Send message only after call ends (timeout / terminate / reject), was NOT answered, AND caller called > 3 times (4th+ call)
      if (
        (call.status === "timeout" || call.status === "terminate" || call.status === "reject") &&
        !tracked.accepted &&
        !tracked.replied
      ) {
        tracked.replied = true;
        activeCalls.delete(call.id);

        const now = Date.now();
        const prev = missedCallTracker.get(call.from);
        const count = prev && now - prev.lastCallAt < MISSED_CALL_WINDOW_MS ? prev.count + 1 : 1;
        missedCallTracker.set(call.from, { count, lastCallAt: now });

        const contact = getOrCreateContact(call.from);
        appendContactMessage(contact, "user", `[Missed WhatsApp Call #${count}]`);

        if (!profile.botEnabled || contact.muted) continue;

        if (count <= 3) {
          pushLog("info", `${contact.name} ${count} bar call diyeche (3 bar-er beshi na howa porjonto SMS pathabe na).`);
          continue;
        }

        const callReply =
          (profile.missedCallMessage || "").trim() ||
          "Sorry, ekhon call-e kotha bolte parbo na. Ja bolar ache please ekhane message/SMS kore bolo.";

        // Wait 2 seconds after call disconnects, then send the SMS/message
        setTimeout(async () => {
          try {
            await sock.sendMessage(call.from, { text: callReply });
            appendContactMessage(contact, "bot", callReply);
            pushLog("replied", `-> ${contact.name} (${count}th Missed Call Reply): ${callReply}`);
          } catch (err) {
            pushLog("error", `Missed call reply error (${contact.name}): ${err?.message || err}`);
          }
        }, 2000);
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;

    for (const msg of messages) {
      if (!msg.message) continue;

      const jid = msg.key.remoteJid;
      if (!jid) continue;

      const msgTimestamp = Number(msg.messageTimestamp || 0);
      if (msgTimestamp > 0 && msgTimestamp < BOT_START_EPOCH_SEC - 10) continue;

      const text = extractMessageText(msg.message);
      if (!text) continue;

      // GROUP MESSAGES: Strictly READ-ONLY — save & summarize, NEVER reply!
      if (jid.endsWith("@g.us")) {
        const group = getOrCreateGroup(jid);
        const sender = msg.key.fromMe
          ? profile.ownerName || "You"
          : msg.pushName || (msg.key.participant ? msg.key.participant.split("@")[0] : "Member");

        const groupMsgEntry = {
          sender,
          text,
          timestamp: new Date().toISOString(),
        };
        group.messages.push(groupMsgEntry);
        if (group.messages.length > 100) {
          group.messages = group.messages.slice(-100);
        }
        recordMessageInSession(group, groupMsgEntry);
        group.lastActive = groupMsgEntry.timestamp;
        group.messageCount = (group.messageCount || 0) + 1;
        group.pendingForSummary = (group.pendingForSummary || 0) + 1;
        saveJson(GROUPS_FILE, groups);

        resolveGroupName(sock, jid);
        scheduleGroupSummary(jid);
        continue; // STRICTLY NO REPLY TO GROUPS!
      }

      if (shouldIgnoreJid(jid)) continue;

      // If the OWNER manually typed a message on their phone (not sent by this bot), learn from it!
      if (msg.key.fromMe) {
        if (!sentMessageStore.has(msg.key.id)) {
          const contact = getOrCreateContact(jid);
          appendContactMessage(contact, "owner", text);
          if (learning.autoUpgradeEnabled) {
            learning.pendingOwnerSamples = [...(learning.pendingOwnerSamples || []), text].slice(-20);
            saveJson(LEARNING_FILE, learning);
            pushLog("info", `[LEARN] Tomar real reply observe koreche (${learning.pendingOwnerSamples.length}/3).`);
            if (learning.pendingOwnerSamples.length >= 3) {
              runSelfUpgrade("Owner real replies");
            }
          }
        }
        continue;
      }

      const contact = getOrCreateContact(jid, msg.pushName);
      appendContactMessage(contact, "user", text);
      pushLog("incoming", `${contact.name}: ${text}`);

      if (!profile.botEnabled) {
        pushLog("info", `Bot paused ache — ${contact.name}-ke reply dewa hoyni.`);
        continue;
      }
      if (contact.muted) {
        pushLog("info", `${contact.name} muted ache — auto-reply skip kora hoyeche.`);
        continue;
      }

      const delayMs = Math.max(1000, Number(profile.replyDelaySec || 5) * 1000);
      const existing = pendingReplies.get(jid);
      if (existing) {
        clearTimeout(existing.timer);
        existing.messages.push(text);
      } else {
        pendingReplies.set(jid, { messages: [text], timer: null });
      }

      const entry = pendingReplies.get(jid);
      entry.timer = setTimeout(async () => {
        pendingReplies.delete(jid);
        const combinedText = entry.messages.join("\n");

        try {
          await sock.sendPresenceUpdate("composing", jid);
          const reply = await generateBanglishReply(contact, combinedText);
          if (!reply) {
            await sock.sendPresenceUpdate("paused", jid);
            return;
          }

          const sent = await sock.sendMessage(jid, { text: reply });
          if (sent?.key?.id && sent?.message) {
            sentMessageStore.set(sent.key.id, sent.message);
            if (sentMessageStore.size > 200) {
              const firstKey = sentMessageStore.keys().next().value;
              sentMessageStore.delete(firstKey);
            }
          }
          await sock.sendPresenceUpdate("paused", jid);
          appendContactMessage(contact, "bot", reply);
          pushLog("replied", `-> ${contact.name}: ${reply}`);

          // Update contact summary/notes in background
          updateContactSummary(contact, combinedText, reply);
        } catch (err) {
          pushLog("error", `Reply error (${contact.name}): ${err?.message || err}`);
        }
      }, delayMs);
    }
  });
  } catch (err) {
    isReconnecting = false;
    pushLog("error", `WhatsApp connection error: ${err?.message || err}. 5s por abar try korchi...`);
    setTimeout(startWhatsApp, 5000);
  }
}

// --- Express Web Dashboard API ---
const app = express();
app.use(express.json({ limit: "2mb" }));

function isLoopbackAddress(addr = "") {
  return (
    addr === "127.0.0.1" ||
    addr === "::1" ||
    addr === "::ffff:127.0.0.1" ||
    addr.startsWith("127.")
  );
}

// Allow LAN/Webhook traffic ONLY on /api/bridge/* and /webhooks/* unless ALLOW_REMOTE_DASHBOARD=true
app.use((req, res, next) => {
  if (
    process.env.ALLOW_REMOTE_DASHBOARD === "true" ||
    req.path.startsWith("/api/bridge") ||
    req.path.startsWith("/webhooks")
  ) {
    return next();
  }
  const remote = req.socket?.remoteAddress || "";
  if (isLoopbackAddress(remote)) {
    return next();
  }
  return res.status(403).json({ error: "Dashboard is restricted to localhost. Set ALLOW_REMOTE_DASHBOARD=true for remote access." });
});

app.use(express.static(path.join(__dirname, "public")));

// --- Multi-Platform Engine (Messenger, Instagram, X, Imo, Telegram, Universal Mobile Bridge) ---
const seenExternalMsgIds = new Set();
let telegramUpdateOffset = 0;
let platformPollTimersStarted = false;

function rememberExternalMsgId(id) {
  if (!id) return false;
  if (seenExternalMsgIds.has(id)) return true;
  seenExternalMsgIds.add(id);
  if (seenExternalMsgIds.size > 1200) {
    const oldest = seenExternalMsgIds.values().next().value;
    seenExternalMsgIds.delete(oldest);
  }
  return false;
}

function getLocalLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if ((net.family === "IPv4" || net.family === 4) && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

function isPlatformEnabled(platform) {
  if (platform === "whatsapp") return true;
  if (platform === "imo") return Boolean(platformsConfig.imo?.enabled);
  if (platform === "messenger") return Boolean(platformsConfig.messenger?.enabled || platformsConfig.bridge?.enabled);
  if (platform === "instagram") return Boolean(platformsConfig.instagram?.enabled || platformsConfig.bridge?.enabled);
  if (platform === "x") return Boolean(platformsConfig.x?.enabled || platformsConfig.bridge?.enabled);
  if (platform === "telegram") return Boolean(platformsConfig.telegram?.enabled || platformsConfig.bridge?.enabled);
  return true;
}

async function handleExternalIncomingMessage({
  platform,
  senderId,
  senderName,
  text,
  isGroup = false,
  groupName = "",
  sendReplyFn = null,
  waitReplyNow = false,
  skipDelay = false,
}) {
  const cleanPlatform = normalizePlatformName(platform);
  const cleanText = String(text || "").trim();
  if (!cleanText) return { ok: true, skipped: "empty", reply: "" };

  const safeId = String(senderId || senderName || "unknown").trim();

  // STRICT RULE: Group chats across ALL platforms are 100% READ-ONLY (summarize in Bangla, NEVER reply)
  if (isGroup) {
    const groupJid = `${cleanPlatform}:group:${groupName || safeId}`;
    const grp = getOrCreateGroup(groupJid, cleanPlatform, groupName || safeId);
    const groupMsgEntry = {
      sender: senderName || safeId,
      text: cleanText,
      timestamp: new Date().toISOString(),
    };
    grp.messages.push(groupMsgEntry);
    if (grp.messages.length > 100) grp.messages = grp.messages.slice(-100);
    recordMessageInSession(grp, groupMsgEntry);
    grp.lastActive = groupMsgEntry.timestamp;
    grp.messageCount = (grp.messageCount || 0) + 1;
    grp.pendingForSummary = (grp.pendingForSummary || 0) + 1;
    saveJson(GROUPS_FILE, groups);
    scheduleGroupSummary(groupJid);
    pushLog("info", `[${cleanPlatform.toUpperCase()} GROUP READ-ONLY] ${grp.name} (${senderName || safeId}): ${cleanText}`);
    return { ok: true, skipped: "group_read_only", reply: "" };
  }

  const digits = safeId.replace(/\D/g, "");
  if (digits && getIgnoredSet().has(digits)) {
    return { ok: true, skipped: "ignored_number", reply: "" };
  }

  const contactJid = `${cleanPlatform}:${safeId}`;
  const contact = getOrCreateContact(contactJid, senderName || safeId, cleanPlatform);
  appendContactMessage(contact, "user", cleanText);
  pushLog("incoming", `[${cleanPlatform.toUpperCase()}] ${contact.name}: ${cleanText}`);

  if (!profile.botEnabled || !isPlatformEnabled(cleanPlatform)) {
    pushLog("info", `[${cleanPlatform.toUpperCase()}] Auto-reply paused/disabled — ${contact.name}-ke reply dewa hoyni.`);
    return { ok: true, skipped: "bot_paused", reply: "" };
  }
  if (contact.muted) {
    pushLog("info", `[${cleanPlatform.toUpperCase()}] ${contact.name} muted ache — skip.`);
    return { ok: true, skipped: "contact_muted", reply: "" };
  }

  if (waitReplyNow) {
    if (!skipDelay) {
      const bridgeWaitMs = Math.min(3500, Math.max(500, Number(profile.replyDelaySec || 5) * 600));
      await new Promise((r) => setTimeout(r, bridgeWaitMs));
    }
    const reply = await generateBanglishReply(contact, cleanText);
    if (!reply) return { ok: true, reply: "" };
    if (sendReplyFn) {
      await sendReplyFn(reply);
    }
    appendContactMessage(contact, "bot", reply);
    pushLog("replied", `[${cleanPlatform.toUpperCase()}] -> ${contact.name}: ${reply}`);
    updateContactSummary(contact, cleanText, reply);
    return { ok: true, platform: cleanPlatform, reply, contact };
  }

  // Asynchronous debounced reply (matches WhatsApp 5s smart batching)
  const delayMs = Math.max(1000, Number(profile.replyDelaySec || 5) * 1000);
  const existing = pendingReplies.get(contactJid);
  if (existing) {
    clearTimeout(existing.timer);
    existing.messages.push(cleanText);
  } else {
    pendingReplies.set(contactJid, { messages: [cleanText], timer: null });
  }

  const entry = pendingReplies.get(contactJid);
  entry.timer = setTimeout(async () => {
    pendingReplies.delete(contactJid);
    const combinedText = entry.messages.join("\n");
    try {
      const reply = await generateBanglishReply(contact, combinedText);
      if (!reply) return;
      if (sendReplyFn) {
        await sendReplyFn(reply);
      }
      appendContactMessage(contact, "bot", reply);
      pushLog("replied", `[${cleanPlatform.toUpperCase()}] -> ${contact.name}: ${reply}`);
      updateContactSummary(contact, combinedText, reply);
    } catch (err) {
      pushLog("error", `[${cleanPlatform.toUpperCase()}] Reply error (${contact.name}): ${err?.message || err}`);
    }
  }, delayMs);

  return { ok: true, queued: true };
}

// --- Official Outbound API Helpers ---
async function sendMetaGraphMessage(platform, recipientId, text) {
  const isIg = platform === "instagram";
  const token = isIg
    ? (platformsConfig.instagram.accessToken || platformsConfig.messenger.pageAccessToken)
    : platformsConfig.messenger.pageAccessToken;
  if (!token) throw new Error(`${platform} Access Token missing`);

  const targetNode = isIg && platformsConfig.instagram.igAccountId ? platformsConfig.instagram.igAccountId : "me";
  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(targetNode)}/messages?access_token=${encodeURIComponent(token)}`;
  const payload = isIg
    ? { recipient: { id: recipientId }, message: { text } }
    : { recipient: { id: recipientId }, messaging_type: "RESPONSE", message: { text } };

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    throw new Error(`Meta API ${resp.status}: ${errBody.slice(0, 180)}`);
  }
}

async function sendXDirectMessage(participantId, text) {
  const token = platformsConfig.x.userAccessToken;
  if (!token) throw new Error("X User Access Token missing");
  const url = `https://api.x.com/2/dm_conversations/with/${encodeURIComponent(participantId)}/messages`;
  const resp = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    throw new Error(`X API ${resp.status}: ${errBody.slice(0, 180)}`);
  }
}

async function sendTelegramMessage(chatId, text) {
  const token = platformsConfig.telegram.botToken;
  if (!token) throw new Error("Telegram Bot Token missing");
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!resp.ok) {
    const errBody = await resp.text().catch(() => "");
    throw new Error(`Telegram API ${resp.status}: ${errBody.slice(0, 180)}`);
  }
}

// --- Background Pollers (Works on localhost without public webhooks!) ---
async function pollMetaPlatform(platform) {
  const isIg = platform === "instagram";
  const cfg = isIg ? platformsConfig.instagram : platformsConfig.messenger;
  if (!cfg.enabled || !cfg.pollEnabled) return;
  const token = isIg ? (cfg.accessToken || platformsConfig.messenger.pageAccessToken) : cfg.pageAccessToken;
  if (!token) return;

  try {
    const url = `https://graph.facebook.com/v21.0/me/conversations?platform=${platform}&fields=participants,messages.limit(3){id,message,from,created_time}&access_token=${encodeURIComponent(token)}`;
    const resp = await fetch(url);
    if (!resp.ok) return;
    const data = await resp.json();
    const selfId = isIg ? (cfg.igAccountId || platformsConfig.messenger.pageId) : cfg.pageId;

    for (const conv of data.data || []) {
      const msgs = (conv.messages?.data || []).slice().reverse();
      for (const m of msgs) {
        if (!m?.id || !m?.message) continue;
        const createdSec = m.created_time ? Math.floor(new Date(m.created_time).getTime() / 1000) : 0;
        if (createdSec && createdSec < BOT_START_EPOCH_SEC - 15) continue;
        if (selfId && m.from?.id === selfId) continue;
        if (rememberExternalMsgId(`${platform}:${m.id}`)) continue;

        const senderId = m.from?.id;
        const senderName = m.from?.name || m.from?.username || senderId;
        if (!senderId) continue;

        await handleExternalIncomingMessage({
          platform,
          senderId,
          senderName,
          text: m.message,
          sendReplyFn: (reply) => sendMetaGraphMessage(platform, senderId, reply),
        });
      }
    }
  } catch {}
}

async function pollXDirectMessages() {
  const cfg = platformsConfig.x;
  if (!cfg.enabled || !cfg.userAccessToken) return;

  try {
    if (!cfg.selfUserId) {
      const meRes = await fetch("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${cfg.userAccessToken}` },
      });
      if (meRes.ok) {
        const meJson = await meRes.json();
        if (meJson.data?.id) {
          cfg.selfUserId = meJson.data.id;
          cfg.username = meJson.data.username || cfg.username;
          saveJson(PLATFORMS_FILE, platformsConfig);
        }
      }
    }

    const url =
      "https://api.x.com/2/dm_events?event_types=MessageCreate&max_results=15&dm_event.fields=id,text,sender_id,created_at&expansions=sender_id&user.fields=name,username";
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${cfg.userAccessToken}` },
    });
    if (!resp.ok) return;
    const data = await resp.json();
    const userMap = new Map();
    for (const u of data.includes?.users || []) {
      userMap.set(u.id, u);
    }

    const events = (data.data || []).slice().reverse();
    for (const ev of events) {
      if (!ev?.id || !ev?.text || !ev?.sender_id) continue;
      if (cfg.selfUserId && ev.sender_id === cfg.selfUserId) continue;
      const createdSec = ev.created_at ? Math.floor(new Date(ev.created_at).getTime() / 1000) : 0;
      if (createdSec && createdSec < BOT_START_EPOCH_SEC - 15) continue;
      if (rememberExternalMsgId(`x:${ev.id}`)) continue;

      const u = userMap.get(ev.sender_id);
      const senderName = u ? `${u.name} (@${u.username})` : ev.sender_id;

      await handleExternalIncomingMessage({
        platform: "x",
        senderId: ev.sender_id,
        senderName,
        text: ev.text,
        sendReplyFn: (reply) => sendXDirectMessage(ev.sender_id, reply),
      });
    }
  } catch {}
}

async function pollTelegramUpdates() {
  const cfg = platformsConfig.telegram;
  if (!cfg.enabled || !cfg.botToken) return;

  try {
    const url = `https://api.telegram.org/bot${cfg.botToken}/getUpdates?offset=${telegramUpdateOffset}&timeout=0`;
    const resp = await fetch(url);
    if (!resp.ok) return;
    const data = await resp.json();
    for (const upd of data.result || []) {
      telegramUpdateOffset = Math.max(telegramUpdateOffset, Number(upd.update_id) + 1);
      const msg = upd.message;
      if (!msg || !msg.text) continue;
      if (msg.date && msg.date < BOT_START_EPOCH_SEC - 15) continue;
      if (msg.from?.is_bot) continue;

      const chatId = String(msg.chat?.id || "");
      if (!chatId) continue;
      const isGroup = msg.chat?.type === "group" || msg.chat?.type === "supergroup";
      const senderName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || msg.from?.username || chatId;

      await handleExternalIncomingMessage({
        platform: "telegram",
        senderId: chatId,
        senderName,
        text: msg.text,
        isGroup,
        groupName: msg.chat?.title || chatId,
        sendReplyFn: (reply) => sendTelegramMessage(chatId, reply),
      });
    }
  } catch {}
}

function startPlatformPollers() {
  if (platformPollTimersStarted) return;
  platformPollTimersStarted = true;

  setInterval(() => pollMetaPlatform("messenger"), 12000);
  setInterval(() => pollMetaPlatform("instagram"), 15000);
  setInterval(() => pollXDirectMessages(), 20000);
  setInterval(() => pollTelegramUpdates(), 4000);
}

// --- Official Meta Webhook (Messenger + Instagram) ---
app.get("/webhooks/meta", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token && token === platformsConfig.messenger.verifyToken) {
    pushLog("success", "[META WEBHOOK] Webhook verified successfully!");
    return res.status(200).send(String(challenge || ""));
  }
  return res.status(403).send("Verification failed");
});

app.post("/webhooks/meta", (req, res) => {
  const body = req.body || {};
  if (body.object !== "page" && body.object !== "instagram") {
    return res.sendStatus(404);
  }
  const platform = body.object === "instagram" ? "instagram" : "messenger";
  res.status(200).send("EVENT_RECEIVED");

  for (const entry of body.entry || []) {
    for (const ev of entry.messaging || []) {
      if (!ev.message || ev.message.is_echo || !ev.message.text) continue;
      const mid = ev.message.mid;
      if (mid && rememberExternalMsgId(`${platform}:${mid}`)) continue;
      const senderId = ev.sender?.id;
      if (!senderId) continue;

      handleExternalIncomingMessage({
        platform,
        senderId,
        senderName: senderId,
        text: ev.message.text,
        sendReplyFn: (reply) => sendMetaGraphMessage(platform, senderId, reply),
      }).catch(() => {});
    }
  }
});

// --- Universal Mobile Notification & Webhook Bridge (Imo, Personal Messenger, Instagram, X, SMS) ---
async function handleBridgeRequest(req, res) {
  if (!platformsConfig.bridge.enabled) {
    return res.status(403).json({ ok: false, error: "Universal Bridge is disabled in settings.", replies: [] });
  }

  const requiredSecret = (platformsConfig.bridge.secretKey || "").trim();
  const isLocalDashboardTest = Boolean(req.body?.fromDashboard && isLoopbackAddress(req.socket?.remoteAddress || ""));
  if (requiredSecret && !isLocalDashboardTest) {
    const provided =
      req.headers["x-bridge-key"] ||
      req.body?.secret ||
      req.query?.secret ||
      "";
    if (String(provided).trim() !== requiredSecret) {
      return res.status(401).json({ ok: false, error: "Invalid bridge secret key.", replies: [] });
    }
  }

  const src = req.method === "GET" ? req.query : req.body || {};
  // Support both direct JSON ({ platform, sender, message }) AND Android AutoResponder schema ({ query: { sender, message, isGroup }, appPackageName })
  const arQuery = src.query && typeof src.query === "object" ? src.query : null;
  const platform = normalizePlatformName(src.platform || req.query?.platform || "", src.appPackageName || src.packageName || "");
  const senderName = String(arQuery?.sender || src.sender || src.senderName || src.from || "User").trim();
  const senderId = String(src.senderId || arQuery?.sender || src.sender || "user").trim();
  const text = String(arQuery?.message || src.message || src.text || "").trim();
  const isGroup = Boolean(arQuery?.isGroup || src.isGroup === true || src.isGroup === "true");
  const groupName = String(src.groupName || (isGroup ? senderName : "")).trim();
  const skipDelay = Boolean(src.skipDelay === true || src.skipDelay === "true");

  if (!text) {
    return res.status(400).json({ ok: false, error: "Missing message text", replies: [] });
  }

  try {
    const result = await handleExternalIncomingMessage({
      platform,
      senderId,
      senderName: isGroup && arQuery?.groupParticipant ? String(arQuery.groupParticipant) : senderName,
      text,
      isGroup,
      groupName,
      waitReplyNow: true,
      skipDelay,
    });
    const reply = result.reply || "";
    return res.json({
      ok: true,
      platform,
      skipped: result.skipped || null,
      reply,
      // Android AutoResponder compatible array:
      replies: reply ? [{ message: reply }] : [],
    });
  } catch (err) {
    pushLog("error", `[BRIDGE ${platform.toUpperCase()}] ${err?.message || err}`);
    return res.status(500).json({ ok: false, error: err?.message || String(err), replies: [] });
  }
}

app.post("/api/bridge/incoming", handleBridgeRequest);
app.get("/api/bridge/incoming", handleBridgeRequest);

// --- Platform Settings & Connection Test Endpoints ---
function maskToken(t) {
  const s = String(t || "").trim();
  if (!s) return "";
  return s.length > 8 ? `••••••••${s.slice(-4)}` : "••••••••";
}

app.get("/api/platforms", (_req, res) => {
  const lanIps = getLocalLanIps();
  const bridgeUrls = [
    `http://127.0.0.1:${PORT}/api/bridge/incoming`,
    ...lanIps.map((ip) => `http://${ip}:${PORT}/api/bridge/incoming`),
  ];

  res.json({
    whatsapp: {
      enabled: true,
      connectionStatus,
      connectedPhone,
    },
    messenger: {
      ...platformsConfig.messenger,
      pageAccessToken: maskToken(platformsConfig.messenger.pageAccessToken),
      hasToken: Boolean(platformsConfig.messenger.pageAccessToken),
    },
    instagram: {
      ...platformsConfig.instagram,
      accessToken: maskToken(platformsConfig.instagram.accessToken),
      hasToken: Boolean(platformsConfig.instagram.accessToken),
    },
    x: {
      ...platformsConfig.x,
      userAccessToken: maskToken(platformsConfig.x.userAccessToken),
      hasToken: Boolean(platformsConfig.x.userAccessToken),
    },
    imo: {
      ...platformsConfig.imo,
    },
    telegram: {
      ...platformsConfig.telegram,
      botToken: maskToken(platformsConfig.telegram.botToken),
      hasToken: Boolean(platformsConfig.telegram.botToken),
    },
    bridge: {
      ...platformsConfig.bridge,
      secretKey: maskToken(platformsConfig.bridge.secretKey),
      hasSecret: Boolean(platformsConfig.bridge.secretKey),
      urls: bridgeUrls,
      webhookUrl: lanIps[0] ? `http://${lanIps[0]}:${PORT}/webhooks/meta` : `http://127.0.0.1:${PORT}/webhooks/meta`,
    },
  });
});

app.post("/api/platforms", (req, res) => {
  const b = req.body || {};

  if (b.messenger && typeof b.messenger === "object") {
    if (typeof b.messenger.enabled === "boolean") platformsConfig.messenger.enabled = b.messenger.enabled;
    if (typeof b.messenger.pollEnabled === "boolean") platformsConfig.messenger.pollEnabled = b.messenger.pollEnabled;
    if (typeof b.messenger.verifyToken === "string" && b.messenger.verifyToken.trim()) {
      platformsConfig.messenger.verifyToken = b.messenger.verifyToken.trim();
    }
    if (typeof b.messenger.pageId === "string") platformsConfig.messenger.pageId = b.messenger.pageId.trim();
    if (typeof b.messenger.pageAccessToken === "string") {
      const t = b.messenger.pageAccessToken.trim();
      if (!t) platformsConfig.messenger.pageAccessToken = "";
      else if (!t.startsWith("••••")) platformsConfig.messenger.pageAccessToken = t;
    }
  }

  if (b.instagram && typeof b.instagram === "object") {
    if (typeof b.instagram.enabled === "boolean") platformsConfig.instagram.enabled = b.instagram.enabled;
    if (typeof b.instagram.pollEnabled === "boolean") platformsConfig.instagram.pollEnabled = b.instagram.pollEnabled;
    if (typeof b.instagram.igAccountId === "string") platformsConfig.instagram.igAccountId = b.instagram.igAccountId.trim();
    if (typeof b.instagram.accessToken === "string") {
      const t = b.instagram.accessToken.trim();
      if (!t) platformsConfig.instagram.accessToken = "";
      else if (!t.startsWith("••••")) platformsConfig.instagram.accessToken = t;
    }
  }

  if (b.x && typeof b.x === "object") {
    if (typeof b.x.enabled === "boolean") platformsConfig.x.enabled = b.x.enabled;
    if (typeof b.x.selfUserId === "string") platformsConfig.x.selfUserId = b.x.selfUserId.trim();
    if (typeof b.x.userAccessToken === "string") {
      const t = b.x.userAccessToken.trim();
      if (!t) platformsConfig.x.userAccessToken = "";
      else if (!t.startsWith("••••")) platformsConfig.x.userAccessToken = t;
    }
  }

  if (b.imo && typeof b.imo === "object") {
    if (typeof b.imo.enabled === "boolean") platformsConfig.imo.enabled = b.imo.enabled;
  }

  if (b.telegram && typeof b.telegram === "object") {
    if (typeof b.telegram.enabled === "boolean") platformsConfig.telegram.enabled = b.telegram.enabled;
    if (typeof b.telegram.botToken === "string") {
      const t = b.telegram.botToken.trim();
      if (!t) platformsConfig.telegram.botToken = "";
      else if (!t.startsWith("••••")) platformsConfig.telegram.botToken = t;
    }
  }

  if (b.bridge && typeof b.bridge === "object") {
    if (typeof b.bridge.enabled === "boolean") platformsConfig.bridge.enabled = b.bridge.enabled;
    if (typeof b.bridge.secretKey === "string") {
      const s = b.bridge.secretKey.trim();
      if (!s) platformsConfig.bridge.secretKey = "";
      else if (!s.startsWith("••••")) platformsConfig.bridge.secretKey = s;
    }
  }

  saveJson(PLATFORMS_FILE, platformsConfig);
  pushLog("info", "Multi-platform settings save hoyeche!");
  res.json({ ok: true });
});

app.post("/api/platforms/verify/:platform", async (req, res) => {
  const p = req.params.platform;
  try {
    if (p === "messenger") {
      const token = platformsConfig.messenger.pageAccessToken;
      if (!token) return res.status(400).json({ ok: false, error: "Messenger Page Access Token boshao age." });
      const r = await fetch(`https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(token)}`);
      const d = await r.json();
      if (!r.ok) return res.status(400).json({ ok: false, error: d.error?.message || "Invalid Meta token" });
      platformsConfig.messenger.pageId = d.id || "";
      platformsConfig.messenger.pageName = d.name || "";
      saveJson(PLATFORMS_FILE, platformsConfig);
      return res.json({ ok: true, info: `Connected Page: ${d.name} (${d.id})` });
    }
    if (p === "instagram") {
      const token = platformsConfig.instagram.accessToken || platformsConfig.messenger.pageAccessToken;
      if (!token) return res.status(400).json({ ok: false, error: "Instagram Access Token boshao age." });
      const r = await fetch(`https://graph.facebook.com/v21.0/me?fields=id,name,username&access_token=${encodeURIComponent(token)}`);
      const d = await r.json();
      if (!r.ok) return res.status(400).json({ ok: false, error: d.error?.message || "Invalid Instagram token" });
      platformsConfig.instagram.username = d.username || d.name || "";
      if (!platformsConfig.instagram.igAccountId && d.id) platformsConfig.instagram.igAccountId = d.id;
      saveJson(PLATFORMS_FILE, platformsConfig);
      return res.json({ ok: true, info: `Connected IG: ${d.username || d.name} (${d.id})` });
    }
    if (p === "x") {
      const token = platformsConfig.x.userAccessToken;
      if (!token) return res.status(400).json({ ok: false, error: "X OAuth2 User Access Token boshao age." });
      const r = await fetch("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await r.json();
      if (!r.ok) return res.status(400).json({ ok: false, error: d.detail || d.title || "Invalid X token" });
      platformsConfig.x.selfUserId = d.data?.id || "";
      platformsConfig.x.username = d.data?.username || "";
      saveJson(PLATFORMS_FILE, platformsConfig);
      return res.json({ ok: true, info: `Connected X: @${d.data?.username} (${d.data?.id})` });
    }
    if (p === "telegram") {
      const token = platformsConfig.telegram.botToken;
      if (!token) return res.status(400).json({ ok: false, error: "Telegram Bot Token boshao age." });
      const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const d = await r.json();
      if (!r.ok || !d.ok) return res.status(400).json({ ok: false, error: d.description || "Invalid Telegram token" });
      platformsConfig.telegram.botUsername = d.result?.username || "";
      saveJson(PLATFORMS_FILE, platformsConfig);
      return res.json({ ok: true, info: `Connected Bot: @${d.result?.username}` });
    }
    return res.status(400).json({ ok: false, error: "Unsupported verify target" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err?.message || String(err) });
  }
});

app.get("/api/status", (_req, res) => {
  const contactList = Object.values(contacts);
  const activeAcc = getActiveAccount();
  const activePlatforms = ["whatsapp"];
  if (platformsConfig.messenger.enabled) activePlatforms.push("messenger");
  if (platformsConfig.instagram.enabled) activePlatforms.push("instagram");
  if (platformsConfig.x.enabled) activePlatforms.push("x");
  if (platformsConfig.imo.enabled && platformsConfig.bridge.enabled) activePlatforms.push("imo");
  if (platformsConfig.telegram.enabled) activePlatforms.push("telegram");
  if (platformsConfig.bridge.enabled) activePlatforms.push("bridge");

  res.json({
    connectionStatus,
    connectedPhone,
    activeAccount: activeAcc,
    qrDataUrl: latestQrDataUrl,
    botEnabled: Boolean(profile.botEnabled),
    hasApiKey: Boolean(getActiveApiKey()),
    replyDelaySec: profile.replyDelaySec,
    model: profile.geminiModel,
    totalContacts: contactList.length,
    totalMessages: contactList.reduce((acc, c) => acc + (c.messageCount || 0), 0),
    activePlatforms,
    logs: recentLogs,
  });
});

app.get("/api/accounts", (_req, res) => {
  res.json({
    activeAccountId: accountsState.activeAccountId,
    accounts: accountsState.accounts.map((a) => ({
      ...a,
      hasSavedSession: fs.existsSync(path.join(getAccountAuthDir(a.id), "creds.json")),
    })),
    connectionStatus,
    connectedPhone,
    qrDataUrl: latestQrDataUrl,
  });
});

app.post("/api/accounts/add", (req, res) => {
  const label = String(req.body?.label || "").trim() || `Account ${accountsState.accounts.length + 1}`;
  const id = `acc_${Date.now()}`;
  const newAcc = { id, label, phone: "" };
  accountsState.accounts.push(newAcc);
  accountsState.activeAccountId = id;
  saveJson(ACCOUNTS_FILE, accountsState);

  stopCurrentSocket();
  pushLog("info", `Notun account "${label}" add & switch kora hoyeche. QR scan koro...`);
  setTimeout(startWhatsApp, 400);
  res.json({ ok: true, account: newAcc });
});

app.post("/api/accounts/switch", (req, res) => {
  const accountId = String(req.body?.accountId || "");
  const target = accountsState.accounts.find((a) => a.id === accountId);
  if (!target) return res.status(404).json({ error: "Account not found" });

  accountsState.activeAccountId = target.id;
  saveJson(ACCOUNTS_FILE, accountsState);

  stopCurrentSocket();
  pushLog("info", `Account switch kora hoyeche -> "${target.label}"`);
  setTimeout(startWhatsApp, 400);
  res.json({ ok: true, activeAccount: target });
});

app.post("/api/accounts/logout", async (req, res) => {
  const accountId = String(req.body?.accountId || accountsState.activeAccountId);
  const target = accountsState.accounts.find((a) => a.id === accountId);
  if (!target) return res.status(404).json({ error: "Account not found" });

  const isCurrent = target.id === accountsState.activeAccountId;
  if (isCurrent && waSock) {
    try {
      await waSock.logout();
    } catch {}
    stopCurrentSocket();
  }

  fs.rmSync(getAccountAuthDir(target.id), { recursive: true, force: true });
  target.phone = "";
  saveJson(ACCOUNTS_FILE, accountsState);
  pushLog("warn", `"${target.label}" logged out hoyeche.`);

  if (isCurrent) {
    connectionStatus = "logged_out";
    latestQrDataUrl = null;
    connectedPhone = "";
  }
  res.json({ ok: true });
});

app.post("/api/accounts/login", (req, res) => {
  const accountId = String(req.body?.accountId || accountsState.activeAccountId);
  const target = accountsState.accounts.find((a) => a.id === accountId);
  if (!target) return res.status(404).json({ error: "Account not found" });

  accountsState.activeAccountId = target.id;
  saveJson(ACCOUNTS_FILE, accountsState);
  stopCurrentSocket();
  pushLog("info", `"${target.label}" login shuru hocche...`);
  setTimeout(startWhatsApp, 300);
  res.json({ ok: true });
});

app.post("/api/accounts/delete", (req, res) => {
  const accountId = String(req.body?.accountId || "");
  if (accountsState.accounts.length <= 1) {
    return res.status(400).json({ error: "Antoto 1ta account rakhte hobe." });
  }
  const idx = accountsState.accounts.findIndex((a) => a.id === accountId);
  if (idx === -1) return res.status(404).json({ error: "Account not found" });

  const [removed] = accountsState.accounts.splice(idx, 1);
  const wasActive = accountsState.activeAccountId === removed.id;
  if (wasActive) {
    stopCurrentSocket();
    accountsState.activeAccountId = accountsState.accounts[0].id;
  }
  fs.rmSync(getAccountAuthDir(removed.id), { recursive: true, force: true });
  saveJson(ACCOUNTS_FILE, accountsState);
  pushLog("warn", `Account "${removed.label}" delete kora hoyeche.`);

  if (wasActive) {
    setTimeout(startWhatsApp, 400);
  }
  res.json({ ok: true });
});

app.get("/api/profile", (_req, res) => {
  res.json({
    ...profile,
    geminiApiKey: getActiveApiKey() ? "••••••••" + getActiveApiKey().slice(-4) : "",
    hasApiKey: Boolean(getActiveApiKey()),
  });
});

app.post("/api/profile", (req, res) => {
  const body = req.body || {};
  if (typeof body.ownerName === "string") profile.ownerName = body.ownerName.trim();
  if (typeof body.currentStatus === "string") profile.currentStatus = body.currentStatus.trim();
  if (typeof body.aboutMe === "string") profile.aboutMe = body.aboutMe.trim();
  if (typeof body.speakingStyle === "string") profile.speakingStyle = body.speakingStyle.trim();
  if (typeof body.missedCallMessage === "string") profile.missedCallMessage = body.missedCallMessage.trim();
  if (typeof body.ignoredNumbers === "string") profile.ignoredNumbers = body.ignoredNumbers.trim();
  if (typeof body.geminiModel === "string" && body.geminiModel.trim()) {
    profile.geminiModel = body.geminiModel.trim();
  }
  if (body.replyDelaySec !== undefined) {
    profile.replyDelaySec = Math.max(1, Math.min(60, Number(body.replyDelaySec) || 5));
  }
  if (typeof body.botEnabled === "boolean") {
    profile.botEnabled = body.botEnabled;
  }
  if (typeof body.geminiApiKey === "string") {
    const trimmed = body.geminiApiKey.trim();
    if (trimmed && !trimmed.startsWith("••••")) {
      profile.geminiApiKey = trimmed;
    }
  }

  saveJson(PROFILE_FILE, profile);
  pushLog("info", "Tomar profile & bot settings update hoyeche!");
  res.json({ ok: true, hasApiKey: Boolean(getActiveApiKey()) });
});

app.post("/api/toggle-bot", (req, res) => {
  profile.botEnabled = typeof req.body?.enabled === "boolean" ? req.body.enabled : !profile.botEnabled;
  saveJson(PROFILE_FILE, profile);
  pushLog("info", profile.botEnabled ? "Auto-reply CHALU kora hoyeche." : "Auto-reply PAUSE kora hoyeche.");
  res.json({ ok: true, botEnabled: profile.botEnabled });
});

app.get("/api/contacts", (_req, res) => {
  const list = Object.values(contacts).sort(
    (a, b) => new Date(b.lastActive || 0).getTime() - new Date(a.lastActive || 0).getTime()
  );
  res.json(list);
});

app.post("/api/contacts/:jid/update", (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  const contact = contacts[jid];
  if (!contact) return res.status(404).json({ error: "Contact not found" });

  if (typeof req.body.name === "string" && req.body.name.trim()) {
    contact.name = req.body.name.trim();
  }
  if (typeof req.body.manualNote === "string") {
    contact.manualNote = req.body.manualNote.trim();
  }
  if (typeof req.body.summary === "string") {
    contact.summary = req.body.summary.trim();
  }
  if (typeof req.body.muted === "boolean") {
    contact.muted = req.body.muted;
  }
  if (typeof req.body.funMode === "boolean") {
    contact.funMode = req.body.funMode;
    // Clear previous Gemini interaction chain so tone switches immediately
    conversationMap.delete(jid);
  }

  saveJson(CONTACTS_FILE, contacts);
  res.json({ ok: true, contact });
});

app.delete("/api/contacts/:jid", (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  if (!contacts[jid]) return res.status(404).json({ error: "Contact not found" });
  delete contacts[jid];
  conversationMap.delete(jid);
  saveJson(CONTACTS_FILE, contacts);
  res.json({ ok: true });
});

app.delete("/api/contacts/:jid/sessions/:sessionId", (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  const contact = contacts[jid];
  if (!contact) return res.status(404).json({ error: "Contact not found" });
  contact.sessions = (contact.sessions || []).filter((s) => s.id !== req.params.sessionId);
  saveJson(CONTACTS_FILE, contacts);
  res.json({ ok: true, contact });
});

app.get("/api/groups", (_req, res) => {
  const list = Object.values(groups).sort(
    (a, b) => new Date(b.lastActive || 0).getTime() - new Date(a.lastActive || 0).getTime()
  );
  res.json(list);
});

app.post("/api/groups/:jid/summarize", async (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  const result = await summarizeGroup(jid);
  res.status(result.ok ? 200 : 400).json(result);
});

app.delete("/api/groups/:jid", (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  if (!groups[jid]) return res.status(404).json({ error: "Group not found" });
  delete groups[jid];
  saveJson(GROUPS_FILE, groups);
  res.json({ ok: true });
});

app.delete("/api/groups/:jid/sessions/:sessionId", (req, res) => {
  const jid = decodeURIComponent(req.params.jid);
  const group = groups[jid];
  if (!group) return res.status(404).json({ error: "Group not found" });
  group.sessions = (group.sessions || []).filter((s) => s.id !== req.params.sessionId);
  saveJson(GROUPS_FILE, groups);
  res.json({ ok: true, group });
});

app.get("/api/brain-memory", (_req, res) => {
  res.json(brainMemory);
});

app.post("/api/brain-memory", async (req, res) => {
  const instruction = String(req.body?.instruction || "").trim();
  if (!instruction) {
    return res.status(400).json({ error: "Box-e kichu likhe tarpor Update Memory click koro!" });
  }

  let extractedPoints = [instruction];
  const apiKey = getActiveApiKey();

  if (apiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey });
      const model = profile.geminiModel || "gemini-3.5-flash-lite";
      const existingText = brainMemory.memoryPoints.map((m, i) => `${i + 1}. ${m.text}`).join("\n") || "(None)";
      const prompt = `Existing Bot Memory:
${existingText}

New instruction / explanation from the owner:
"${instruction}"

Task: Extract 1 to 4 clear, concise memory points (in the same language as the owner — Bangla/Banglish/English) capturing EVERY new fact, preference, or instruction the owner just gave. Keep each point short and actionable.
Return ONLY a raw JSON array of strings, e.g. ["Point 1", "Point 2"]. No markdown.`;

      const resp = await ai.interactions.create({
        model,
        input: prompt,
        system_instruction: "Return ONLY a valid JSON array of short strings. No markdown, no extra text.",
        store: false,
      });
      const raw = (resp.output_text || "").trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) {
        extractedPoints = parsed.map((p) => String(p).trim()).filter(Boolean);
      }
    } catch {
      extractedPoints = [instruction];
    }
  }

  const nowIso = new Date().toISOString();
  for (const pt of extractedPoints) {
    brainMemory.memoryPoints.push({
      id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: pt,
      createdAt: nowIso,
    });
  }
  brainMemory.history.unshift({ time: new Date().toLocaleTimeString(), rawInput: instruction });
  if (brainMemory.history.length > 40) brainMemory.history = brainMemory.history.slice(0, 40);

  saveJson(BRAIN_MEMORY_FILE, brainMemory);
  conversationMap.clear();
  pushLog("success", `[BRAIN MEMORY] ${extractedPoints.length} notun instruction memory-te update hoyeche!`);
  res.json({ ok: true, added: extractedPoints, brainMemory });
});

app.put("/api/brain-memory/:id", (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "Text khali rakha jabe na." });
  const item = brainMemory.memoryPoints.find((m) => m.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Memory point not found" });
  item.text = text;
  saveJson(BRAIN_MEMORY_FILE, brainMemory);
  conversationMap.clear();
  res.json({ ok: true, brainMemory });
});

app.delete("/api/brain-memory/:id", (req, res) => {
  brainMemory.memoryPoints = brainMemory.memoryPoints.filter((m) => m.id !== req.params.id);
  saveJson(BRAIN_MEMORY_FILE, brainMemory);
  conversationMap.clear();
  res.json({ ok: true, brainMemory });
});

app.post("/api/brain-memory/clear", (_req, res) => {
  brainMemory = structuredClone(DEFAULT_BRAIN_MEMORY);
  saveJson(BRAIN_MEMORY_FILE, brainMemory);
  conversationMap.clear();
  pushLog("warn", "Brain Memory clear kora hoyeche.");
  res.json({ ok: true, brainMemory });
});

app.get("/api/person-guides", (_req, res) => {
  res.json(personGuides);
});

app.post("/api/person-guides", async (req, res) => {
  const personName = String(req.body?.personName || "").trim();
  const phone = String(req.body?.phone || "").trim();
  const relationAndStyle = String(req.body?.relationAndStyle || "").trim();
  const chatText = String(req.body?.chatText || "").trim();
  const importedFileName = String(req.body?.importedFileName || "").trim();
  const funMode = Boolean(req.body?.funMode);

  if (!personName) {
    return res.status(400).json({ error: "Manush-tar nam likhte hobe!" });
  }
  if (!relationAndStyle && !chatText) {
    return res.status(400).json({ error: "Kivabe kotha bolbe likho, athoba WhatsApp export chat (.txt) upload koro!" });
  }

  let aiLearnedStyleFromChat = "";
  let importedLineCount = 0;

  if (chatText) {
    importedLineCount = chatText.split(/\r?\n/).filter(Boolean).length;
    try {
      aiLearnedStyleFromChat = await analyzeImportedChat(personName, relationAndStyle, chatText);
    } catch (err) {
      return res.status(400).json({ error: `Chat analyze korte problem: ${err?.message || err}` });
    }
  }

  // Update existing guide for the same person if present, else add new
  const existing = personGuides.find(
    (g) => g.personName.toLowerCase() === personName.toLowerCase()
  );

  if (existing) {
    if (phone) existing.phone = phone;
    if (relationAndStyle) existing.relationAndStyle = relationAndStyle;
    existing.funMode = funMode;
    if (aiLearnedStyleFromChat) {
      existing.aiLearnedStyleFromChat = aiLearnedStyleFromChat;
      existing.importedFileName = importedFileName || "Pasted Chat";
      existing.importedLineCount = importedLineCount;
    }
    existing.updatedAt = new Date().toISOString();
    saveJson(PERSON_GUIDES_FILE, personGuides);
    pushLog("success", `[TEACH PERSON] "${personName}"-er guide & chat style update hoyeche!`);
    return res.json({ ok: true, guide: existing, personGuides });
  }

  const guide = {
    id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    personName,
    phone,
    relationAndStyle,
    funMode,
    aiLearnedStyleFromChat,
    importedFileName: chatText ? importedFileName || "Pasted Chat" : "",
    importedLineCount,
    updatedAt: new Date().toISOString(),
  };

  personGuides.unshift(guide);
  saveJson(PERSON_GUIDES_FILE, personGuides);
  pushLog("success", `[TEACH PERSON] "${personName}"-er kotha bolar dhoron shikhe niyeche!`);
  res.json({ ok: true, guide, personGuides });
});

app.delete("/api/person-guides/:id", (req, res) => {
  personGuides = personGuides.filter((g) => g.id !== req.params.id);
  saveJson(PERSON_GUIDES_FILE, personGuides);
  res.json({ ok: true, personGuides });
});

app.get("/api/rules", (_req, res) => {
  res.json(customRules);
});

app.post("/api/rules", (req, res) => {
  const when = String(req.body?.when || "").trim();
  const reply = String(req.body?.reply || "").trim();
  if (!when || !reply) {
    return res.status(400).json({ error: "'Kokhon' ar 'Ki bolbe' duitai likhte hobe!" });
  }
  const rule = {
    id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    when,
    reply,
    createdAt: new Date().toISOString(),
  };
  customRules.push(rule);
  saveJson(RULES_FILE, customRules);
  pushLog("info", `Notun rule shikheche #${customRules.length}: "${when}"`);
  res.json({ ok: true, rule, customRules });
});

app.put("/api/rules/:id", (req, res) => {
  const when = String(req.body?.when || "").trim();
  const reply = String(req.body?.reply || "").trim();
  if (!when || !reply) return res.status(400).json({ error: "Duitai likhte hobe!" });
  const rule = customRules.find((r) => r.id === req.params.id);
  if (!rule) return res.status(404).json({ error: "Rule not found" });
  rule.when = when;
  rule.reply = reply;
  rule.updatedAt = new Date().toISOString();
  saveJson(RULES_FILE, customRules);
  res.json({ ok: true, rule, customRules });
});

app.delete("/api/rules/:id", (req, res) => {
  customRules = customRules.filter((r) => r.id !== req.params.id);
  saveJson(RULES_FILE, customRules);
  res.json({ ok: true, customRules });
});

app.get("/api/daily", (_req, res) => {
  res.json(dailyUpdates);
});

app.post("/api/daily", (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "Kichu likhe add koro." });
  const item = {
    id: `d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    text,
    createdAt: new Date().toISOString(),
  };
  dailyUpdates.push(item);
  saveJson(DAILY_FILE, dailyUpdates);
  pushLog("info", `Daily update #${dailyUpdates.length} added: ${text}`);
  res.json({ ok: true, item, dailyUpdates });
});

app.put("/api/daily/:id", (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "Text khali rakha jabe na." });
  const item = dailyUpdates.find((d) => d.id === req.params.id);
  if (!item) return res.status(404).json({ error: "Item not found" });
  item.text = text;
  item.updatedAt = new Date().toISOString();
  saveJson(DAILY_FILE, dailyUpdates);
  res.json({ ok: true, item, dailyUpdates });
});

app.delete("/api/daily/:id", (req, res) => {
  dailyUpdates = dailyUpdates.filter((d) => d.id !== req.params.id);
  saveJson(DAILY_FILE, dailyUpdates);
  res.json({ ok: true, dailyUpdates });
});

app.post("/api/daily/clear", (_req, res) => {
  dailyUpdates = [];
  saveJson(DAILY_FILE, dailyUpdates);
  pushLog("info", "Daily updates list clear kora hoyeche.");
  res.json({ ok: true, dailyUpdates });
});

app.get("/api/learning", (_req, res) => {
  res.json(learning);
});

app.post("/api/learning", (req, res) => {
  const body = req.body || {};
  if (typeof body.autoUpgradeEnabled === "boolean") {
    learning.autoUpgradeEnabled = body.autoUpgradeEnabled;
  }
  if (typeof body.learnedStyle === "string") {
    learning.learnedStyle = body.learnedStyle.trim();
  }
  if (typeof body.learnedFacts === "string") {
    learning.learnedFacts = body.learnedFacts.trim();
  }
  saveJson(LEARNING_FILE, learning);
  res.json({ ok: true, learning });
});

app.post("/api/learning/upgrade-now", async (_req, res) => {
  const result = await runSelfUpgrade("Manual trigger");
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/test-reply", async (req, res) => {
  const sampleText = String(req.body?.message || "Hi, kemon acho?").trim();
  try {
    const testContact = {
      jid: "test@local",
      phone: "test",
      name: "Test User",
      summary: "",
      manualNote: "",
    };
    const reply = await generateBanglishReply(testContact, sampleText);
    res.json({ ok: true, reply });
  } catch (err) {
    res.status(400).json({ ok: false, error: err?.message || String(err) });
  }
});

app.post("/api/reset/learning", (_req, res) => {
  learning = structuredClone(DEFAULT_LEARNING);
  saveJson(LEARNING_FILE, learning);
  pushLog("warn", "AI Self-Upgrade memory reset kora hoyeche (Lv.0).");
  res.json({ ok: true, learning });
});

app.post("/api/reset/chats", (_req, res) => {
  contacts = {};
  groups = {};
  conversationMap.clear();
  missedCallTracker.clear();
  saveJson(CONTACTS_FILE, contacts);
  saveJson(GROUPS_FILE, groups);
  pushLog("warn", "Sob contacts, groups & conversation summaries clear kora hoyeche.");
  res.json({ ok: true });
});

app.post("/api/reset/factory", async (_req, res) => {
  try {
    const savedApiKey = profile.geminiApiKey || "";
    if (waSock) {
      try {
        await waSock.logout();
      } catch {}
      stopCurrentSocket();
    }

    profile = { ...structuredClone(DEFAULT_PROFILE), geminiApiKey: savedApiKey };
    contacts = {};
    groups = {};
    dailyUpdates = [];
    customRules = [];
    personGuides = [];
    brainMemory = structuredClone(DEFAULT_BRAIN_MEMORY);
    learning = structuredClone(DEFAULT_LEARNING);
    accountsState = structuredClone(DEFAULT_ACCOUNTS);
    platformsConfig = structuredClone(DEFAULT_PLATFORMS);
    conversationMap.clear();
    missedCallTracker.clear();
    seenExternalMsgIds.clear();

    fs.rmSync(ACCOUNTS_AUTH_ROOT, { recursive: true, force: true });
    fs.mkdirSync(ACCOUNTS_AUTH_ROOT, { recursive: true });

    saveJson(PROFILE_FILE, profile);
    saveJson(CONTACTS_FILE, contacts);
    saveJson(GROUPS_FILE, groups);
    saveJson(DAILY_FILE, dailyUpdates);
    saveJson(RULES_FILE, customRules);
    saveJson(PERSON_GUIDES_FILE, personGuides);
    saveJson(BRAIN_MEMORY_FILE, brainMemory);
    saveJson(LEARNING_FILE, learning);
    saveJson(ACCOUNTS_FILE, accountsState);
    saveJson(PLATFORMS_FILE, platformsConfig);

    connectionStatus = "logged_out";
    latestQrDataUrl = null;
    connectedPhone = "";
    pushLog("warn", "Full Factory Reset complete! Notun kore WhatsApp QR scan koro.");
    setTimeout(startWhatsApp, 800);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/reset-auth", async (_req, res) => {
  try {
    const activeAcc = getActiveAccount();
    if (waSock) {
      try {
        await waSock.logout();
      } catch {}
      stopCurrentSocket();
    }
    fs.rmSync(getAccountAuthDir(activeAcc.id), { recursive: true, force: true });
    activeAcc.phone = "";
    saveJson(ACCOUNTS_FILE, accountsState);
    pushLog("warn", `"${activeAcc.label}" session reset kora hoyeche. Notun QR code ashche...`);
    setTimeout(startWhatsApp, 800);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function startInteractiveCli() {
  console.log("\n========================================================");
  console.log("  WhatsApp AI Studio — Terminal CLI Mode");
  console.log("  Commands: /status /pause /resume /contacts /groups");
  console.log("            /daily <text> /apikey <key> /help /quit");
  console.log("========================================================\n");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "wa-bot> ",
  });
  rl.prompt();

  rl.on("line", (line) => {
    const input = line.trim();
    if (!input) {
      rl.prompt();
      return;
    }

    const [cmd, ...rest] = input.split(" ");
    const arg = rest.join(" ").trim();

    switch (cmd.toLowerCase()) {
      case "/help":
        console.log("Commands:\n  /status          - Connection & bot status\n  /pause           - Pause auto-reply\n  /resume          - Resume auto-reply\n  /contacts        - Show contact Bangla summaries\n  /groups          - Show group Bangla summaries\n  /daily <text>    - Add a daily update\n  /apikey <key>    - Save Gemini API key\n  /quit            - Exit bot");
        break;
      case "/status":
        console.log(`Status: ${connectionStatus} | Phone: ${connectedPhone || "-"} | Auto-Reply: ${profile.botEnabled ? "ON" : "PAUSED"} | API Key: ${getActiveApiKey() ? "SET" : "MISSING"} | Contacts: ${Object.keys(contacts).length} | Groups: ${Object.keys(groups).length}`);
        break;
      case "/pause":
        profile.botEnabled = false;
        saveJson(PROFILE_FILE, profile);
        console.log("Auto-Reply PAUSED.");
        break;
      case "/resume":
        profile.botEnabled = true;
        saveJson(PROFILE_FILE, profile);
        console.log("Auto-Reply ON.");
        break;
      case "/contacts": {
        const list = Object.values(contacts);
        if (!list.length) console.log("No contacts yet.");
        for (const c of list) {
          console.log(`- [${(c.platform || "whatsapp").toUpperCase()}] ${c.name} (${c.phone}) [${c.funMode ? "Moja" : "Formal"}]: ${c.summary || "(no summary)"}`);
        }
        break;
      }
      case "/groups": {
        const list = Object.values(groups);
        if (!list.length) console.log("No groups yet.");
        for (const g of list) {
          console.log(`- ${g.name} (${g.messageCount} msgs, READ-ONLY): ${g.summary || "(no summary)"}`);
        }
        break;
      }
      case "/daily":
        if (!arg) {
          dailyUpdates.forEach((d, i) => console.log(`${i + 1}. ${d.text}`));
          if (!dailyUpdates.length) console.log("No daily updates. Use: /daily Ami barite achi");
        } else {
          dailyUpdates.push({ id: `d_${Date.now()}`, text: arg, createdAt: new Date().toISOString() });
          saveJson(DAILY_FILE, dailyUpdates);
          console.log(`Added #${dailyUpdates.length}: ${arg}`);
        }
        break;
      case "/apikey":
        if (!arg) {
          console.log("Usage: /apikey AIzaSy...");
        } else {
          profile.geminiApiKey = arg;
          saveJson(PROFILE_FILE, profile);
          console.log("Gemini API Key saved!");
        }
        break;
      case "/quit":
      case "/exit":
        console.log("Stopping WhatsApp AI Bot...");
        process.exit(0);
      default:
        console.log(`Unknown command "${cmd}". Type /help for commands.`);
    }
    rl.prompt();
  });
}

app.listen(PORT, "0.0.0.0", () => {
  const lanIps = getLocalLanIps();
  if (IS_CLI_MODE) {
    startInteractiveCli();
  } else {
    console.log("\n========================================================");
    console.log(`  Omni AI Personal Assistant Studio Ready!`);
    console.log(`  Dashboard (PC):   http://127.0.0.1:${PORT}`);
    if (lanIps[0]) {
      console.log(`  Phone Bridge URL: http://${lanIps[0]}:${PORT}/api/bridge/incoming`);
    }
    console.log("========================================================\n");
  }
  startPlatformPollers();
  startWhatsApp().catch((err) => {
    pushLog("error", `WhatsApp start error: ${err?.message || err}`);
  });
});
