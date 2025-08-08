require('dotenv').config();
const mongoose = require('mongoose');
const { Telegraf, session, Markup } = require('telegraf');
const Project = require('./models/Project');
const SupportRequest = require('./models/SupportRequest');
const User = require('./models/User');

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_TELEGRAM_ID = Number(process.env.ADMIN_TELEGRAM_ID);

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN missing in .env');
  process.exit(1);
}


mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('MongoDB connected'))
  .catch(err => {
    console.error('MongoDB connection error:', err);
    process.exit(1);
  });


const bot = new Telegraf(BOT_TOKEN);
bot.use(session({
  defaultSession: () => ({})
}));


const mainKeyboard = Markup.keyboard([['Project Name / ID', 'Support']]).resize();


bot.start(async (ctx) => {

  await User.findOneAndUpdate(
    { telegramId: ctx.from.id },
    { $setOnInsert: { telegramId: ctx.from.id } },
    { upsert: true }
  );

  await ctx.reply("Welcome to XV Dev Labs Project Status Bot!");
  await ctx.reply('Choose an option:', mainKeyboard);
});


bot.hears('Support', async (ctx) => {
  ctx.session = ctx.session || {};
  ctx.session.state = 'awaiting_support_message';
  await ctx.reply('Please write your support request and send it.', Markup.inlineKeyboard([
    Markup.button.callback('⬅ Back', 'NAV_BACK'),
    Markup.button.callback('🏠 Home', 'NAV_HOME')
  ]));
});


bot.hears('Project Name / ID', async (ctx) => {
  ctx.session = ctx.session || {};
  ctx.session.state = 'awaiting_project_query';
  await ctx.reply('Please enter your Project Name or ID.', Markup.inlineKeyboard([
    Markup.button.callback('⬅ Back', 'NAV_BACK'),
    Markup.button.callback('🏠 Home', 'NAV_HOME')
  ]));
});


bot.action('NAV_BACK', async (ctx) => {
  ctx.session = ctx.session || {};
  ctx.session.state = null;
  await ctx.answerCbQuery();
  await ctx.reply('Back.', mainKeyboard);
});

bot.action('NAV_HOME', async (ctx) => {
  ctx.session = ctx.session || {};
  ctx.session.state = null;
  await ctx.answerCbQuery();
  await ctx.reply('Home.', mainKeyboard);
});



bot.command('addproject', async (ctx) => {
  console.log('addproject command triggered by:', ctx.from.id);
  if (ctx.from.id !== ADMIN_TELEGRAM_ID) {
    return ctx.reply('❌ You are not authorized to use this command.');
  }
  
  const args = ctx.message.text.split(' ').slice(1);
  if (args.length < 3) {
    return ctx.reply('Usage: /addproject <projectId> <projectName> <status>');
  }

  const projectId = args[0];

  const status = args[args.length - 1];
  const projectName = args.slice(1, args.length - 1).join(' ');

  try {
    const existing = await Project.findOne({ projectId });
    if (existing) {
      return ctx.reply(`Project with ID ${projectId} already exists.`);
    }

    const project = new Project({
      projectId,
      name: projectName,
      status,
      userTelegramIds: [],
    });
    await project.save();
    ctx.reply(`✅ Project ${projectName} added successfully.`);
  } catch (err) {
    ctx.reply('❌ Error adding project: ' + err.message);
  }
});


bot.command('updateproject', async (ctx) => {
  if (ctx.from.id !== ADMIN_TELEGRAM_ID) {
    return ctx.reply('❌ You are not authorized to use this command.');
  }
  const args = ctx.message.text.split(' ').slice(1);
  if (args.length < 2) {
    return ctx.reply('Usage: /updateproject <projectId> <status>');
  }
  const [projectId, ...statusArr] = args;
  const status = statusArr.join(' ');

  try {
    const project = await Project.findOne({ projectId });
    if (!project) {
      return ctx.reply(`Project with ID ${projectId} not found.`);
    }
    project.status = status;
    project.updatedAt = new Date();
    await project.save();
    
  
    const text = `📢 Project ${project.name} has been updated:\nNew Status: ${project.status}`;
    const uniqueIds = Array.from(new Set(project.userTelegramIds || []));
    for (const id of uniqueIds) {
      try {
        await bot.telegram.sendMessage(id, text);
      } catch (e) {
        console.error(`Failed to notify user ${id}:`, e.message);
      }
    }
    ctx.reply(`✅ Project ${project.name} updated successfully.`);
  } catch (err) {
    ctx.reply('❌ Error updating project: ' + err.message);
  }
});


bot.on('text', async (ctx) => {
  ctx.session = ctx.session || {};
  const state = ctx.session.state;
  const text = ctx.message.text.trim();

  if (text.startsWith('LINK-')) {
    const projectId = text.split('-')[1];
    const project = await Project.findOne({ projectId });
    if (project) {
      await User.findOneAndUpdate(
        { telegramId: ctx.from.id },
        { $addToSet: { linkedProjectIds: projectId } },
        { upsert: true }
      );
      await Project.updateOne(
        { projectId },
        { $addToSet: { userTelegramIds: ctx.from.id } }
      );
      await ctx.reply(`Project ${project.name} linked successfully. Current status: ${project.status}`, mainKeyboard);
    } else {
      await ctx.reply('Project not found. Please check your ID or name.', mainKeyboard);
    }
    return;
  }

  if (state === 'awaiting_support_message') {
    ctx.session.pendingSupportMsg = text;
    ctx.session = ctx.session || {};
    ctx.session.state = 'awaiting_support_project';
    await ctx.reply('Please enter your Project Name or ID.', Markup.inlineKeyboard([
      Markup.button.callback('⬅ Back', 'NAV_BACK'),
      Markup.button.callback('🏠 Home', 'NAV_HOME')
    ]));
    return;
  }

  if (state === 'awaiting_support_project') {
    const projectId = text;
    const support = new SupportRequest({
      telegramId: ctx.from.id,
      projectId,
      message: ctx.session.pendingSupportMsg
    });
    await support.save();

    const adminId = ADMIN_TELEGRAM_ID;
    if (adminId) {
      try {
        const user = ctx.from;
        await bot.telegram.sendMessage(adminId, `New support request:\nFrom: ${user.first_name} (${user.id})\nProject: ${projectId}\nMessage: ${support.message}`);
      } catch (err) {
        console.error('Failed to notify admin:', err.message);
      }
    }

    ctx.session = ctx.session || {};
    ctx.session.state = null;
    ctx.session.pendingSupportMsg = null;
    await ctx.reply('Your request has been recorded. Our support team will contact you soon. Thank you for your patience.', mainKeyboard);
    return;
  }

  if (state === 'awaiting_project_query') {
    const projectIdOrName = text;
    const project = await Project.findOne({
      $or: [{ projectId: projectIdOrName }, { name: projectIdOrName }]
    });
    if (!project) {
      await ctx.reply('Project not found. Please check your ID or name.', mainKeyboard);
      ctx.session = ctx.session || {};
      ctx.session.state = null;
      return;
    }
    await User.findOneAndUpdate(
      { telegramId: ctx.from.id },
      { $addToSet: { linkedProjectIds: project.projectId } },
      { upsert: true }
    );
    await Project.updateOne(
      { projectId: project.projectId },
      { $addToSet: { userTelegramIds: ctx.from.id } }
    );
    await ctx.reply(`Current status for ${project.name} (ID: ${project.projectId}):\n${project.status}`, mainKeyboard);
    ctx.session = ctx.session || {};
    ctx.session.state = null;
    return;
  }


  await ctx.reply("I didn't understand. Please use the menu.", mainKeyboard);
});


bot.launch()
  .then(() => console.log('Bot launched!'))
  .catch(err => console.error('Bot launch error:', err));


process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
