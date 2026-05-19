// index.js — Telegram бот для Bothost.ru (один файл, без зависимостей)

const TOKEN = process.env.BOT_TOKEN || '7649496306:AAE3KlVnOPCFGesm3iBUPbT4caxTJYGuatY';
const TELEGRAM_API_URL = `https://api.telegram.org/bot${TOKEN}`;

// Временное хранилище (в памяти)
let userStats = new Map();
const forbiddenWords = ['спам', 'оскорбление', 'мат', 'ругаться'];
const adminIds = [123456789]; // Замените на ваш ID Telegram

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    const update = req.body;

    if (!update.message) {
      return res.status(200).json({ status: 'ignored' });
    }

    await handleUpdate(update);
    return res.status(200).json({ status: 'ok' });
  } catch (error) {
    console.error('Bot error:', error);
    return res.status(500).json({ error: 'Internal server error' });
  }
};

async function handleUpdate(update) {
  const message = update.message;
  const chatId = message.chat.id;
  const text = message.text || '';
  const userId = message.from.id;
  const username = message.from.username || `user${userId}`;

  // Инициализация пользователя
  if (!userStats.has(userId)) {
    userStats.set(userId, {
      points: 0,
      level: 1,
      messages: 0,
      lastMessageTime: 0,
      username: username
    });
  }
  const user = userStats.get(userId);

  // Обработка команд
  if (text.startsWith('/')) {
    await handleCommand(chatId, text, userId, username);
    return;
  }

  // Модерация: проверка запрещённых слов
  if (containsForbiddenWords(text)) {
    await deleteMessage(chatId, message.message_id);
    await sendReply(chatId, `⚠️ @${username}, ваше сообщение удалено за нарушение правил!`);
    return;
  }

  // Анти‑спам: не чаще 1 сообщения в 2 секунды
  const now = Date.now();
  if (now - user.lastMessageTime < 2000) {
    await deleteMessage(chatId, message.message_id);
    await sendReply(chatId, `@${username}, слишком часто пишете! Подождите 2 секунды.`);
    return;
  }
  user.lastMessageTime = now;
  user.messages++;

  // Начисление очков за активность
  user.points += 1;
  await checkLevelUp(userId, chatId, username);
}

async function handleCommand(chatId, text, userId, username) {
  const args = text.split(' ');
  const command = args[0].toLowerCase();

  switch (command) {
    case '/start':
      await sendReply(chatId, 'Привет! Я бот с модерацией и играми. Используйте /help для списка команд.');
      break;
    case '/help':
      await sendReply(chatId,
        '📚 Доступные команды:\n' +
        '/stats — ваша статистика\n' +
        '/level — проверить уровень\n' +
        '/game_dice — сыграть в кости\n' +
        '/add_word [слово] — добавить запрещённое слово\n' +
        '/leaderboard — топ игроков'
      );
      break;
    case '/stats':
      const stats = userStats.get(userId);
      await sendReply(chatId,
        `📊 Ваша статистика:\nОчки: ${stats.points}\nУровень: ${stats.level}\nВсего сообщений: ${stats.messages}`
      );
      break;
    case '/leaderboard':
      const leaderboard = getLeaderboard();
      await sendReply(chatId, leaderboard);
      break;
    case '/level':
      await checkLevelUp(userId, chatId, username, true);
      break;
    case '/game_dice':
      await playDiceGame(chatId, userId, username);
      break;
    case '/add_word':
      if (adminIds.includes(userId)) {
        if (args[1]) {
          forbiddenWords.push(args[1].toLowerCase());
          await sendReply(chatId, `✅ Слово "${args[1]}" добавлено в фильтр.`);
        } else {
          await sendReply(chatId, 'Укажите слово: /add_word [слово]');
        }
      } else {
        await sendReply(chatId, 'У вас нет прав для этой команды.');
      }
      break;
    default:
      await sendReply(chatId, 'Неизвестная команда. Используйте /help.');
  }
}

function getLeaderboard() {
  const sorted = Array.from(userStats.entries())
    .sort((a, b) => b[1].points - a[1].points)
    .slice(0, 5);
  return '🏆 Топ игроков:\n' + sorted.map(([id, stats], i) =>
    `${i + 1}. ${stats.username || 'Пользователь'} — ${stats.points} очков`
  ).join('\n');
}

async function playDiceGame(chatId, userId, username) {
  const botRoll = Math.floor(Math.random() * 6) + 1;
  const userRoll = Math.floor(Math.random() * 6) + 1;

  let resultText = `🎲 Игра в кости:\n@${username} выбросил: ${userRoll}\nБот выбросил: ${botRoll}\n`;

  if (userRoll > botRoll) {
    const user = userStats.get(userId);
    user.points += 10;
    resultText += '🎉 Вы выиграли! +10 очков!';
  } else if (userRoll < botRoll) {
    resultText += '😢 Бот выиграл!';
  } else {
    resultText += '🤝 Ничья!';
  }

  await sendReply(chatId, resultText);
}

async function checkLevelUp(userId, chatId, username, force = false) {
  const user = userStats.get(userId);
  const currentPoints = user.points;
  const newLevel = Math.floor(currentPoints / 50) + 1;

  if (newLevel > user.level || force) {
    user.level = newLevel;
    if (!force) {
      await sendReply(chatId, `🎉 @${username} повысил уровень до ${newLevel}!`);
    }
  }
}

function containsForbiddenWords(text) {
  return forbiddenWords.some(word =>
    text.toLowerCase().includes(word)
  );
}

async function deleteMessage(chatId, messageId) {
  try {
    await fetch(`${TELEGRAM_API_URL}/deleteMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId })
    });
  } catch (error) {
    console.error('Delete message error:', error);
  }
}

async function sendReply(chatId, text) {
  try {
    await fetch(`${TELEGRAM_API_URL}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text,
        parse_mode: 'HTML'
      })
    });
  } catch (error) {
    console.error('Send message error:', error);
  }
}
