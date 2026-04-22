const { setDefaultResultOrder } = require('dns');
setDefaultResultOrder('ipv4first');

process.env.DISCORDJS_NO_DNS_CACHE = "true";

const express = require("express");
const app = express();

const { Client, GatewayIntentBits, EmbedBuilder } = require("discord.js");
const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
  VoiceConnectionStatus,
  entersState,
  getVoiceConnection,
  StreamType,
  generateDependencyReport
} = require("@discordjs/voice");

const ytdlp = require("yt-dlp-exec");
const prism = require("prism-media");

/* 🔥 CHECK DEPENDENCY */
console.log(generateDependencyReport());

/* 🌐 KEEP RENDER ALIVE */
app.get("/", (req, res) => {
  res.send("Bot is alive!");
});

app.listen(process.env.PORT || 3000, () => {
  console.log("🌐 Web server running...");
});

/* ================= CLIENT ================= */
const client = new Client({
  intents:[
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates
  ]
});

/* ================= DATA ================= */
const guilds = new Map();

/* ================= GUILD ================= */
function getGuild(id){
  if(!guilds.has(id)){
    const player = createAudioPlayer({
      behaviors:{ noSubscriber: NoSubscriberBehavior.Play }
    });

    guilds.set(id,{
      queue:[],
      connection:null,
      player,
      text:null,
      volume:1,
      playing:false
    });

    player.on(AudioPlayerStatus.Idle,()=>{
      const g=guilds.get(id);
      if(!g) return;
      g.queue.shift();
      playNext(id);
    });

    player.on(AudioPlayerStatus.Playing,()=>{
      console.log("▶️ Playing");
    });

    player.on("error",(err)=>{
      console.log("❌ Player error:",err.message);
      const g=guilds.get(id);
      if(!g) return;
      g.queue.shift();
      playNext(id);
    });
  }
  return guilds.get(id);
}

/* ================= STREAM ================= */
async function createStream(query){
  const yt = ytdlp.exec(query,{
    format:"bestaudio",
    output:"-",
    defaultSearch:"ytsearch1",
    noPlaylist:true
  });

  const ffmpeg = new prism.FFmpeg({
    args: [
      "-loglevel", "0",
      "-i", "pipe:0",
      "-f", "s16le",
      "-ar", "48000",
      "-ac", "2"
    ]
  });

  const opus = new prism.opus.Encoder({
    rate: 48000,
    channels: 2,
    frameSize: 960
  });

  return yt.stdout.pipe(ffmpeg).pipe(opus);
}

/* ================= PLAY ================= */
async function playNext(guildId){
  const g = getGuild(guildId);
  if(!g || g.queue.length === 0){
    g.playing = false;
    return;
  }

  const query = g.queue[0];
  g.playing = true;

  try{
    const stream = await createStream(query);

    const resource = createAudioResource(stream,{
      inputType: StreamType.Raw,
      inlineVolume:true
    });

    g.player.play(resource);

    const embed = new EmbedBuilder()
      .setTitle("🎵 Now Playing")
      .setDescription(query)
      .setColor("Purple");

    g.text?.send({embeds:[embed]});

  }catch(err){
    console.log("❌ Play error:",err);
    g.queue.shift();
    playNext(guildId);
  }
}

/* ================= READY ================= */
client.once("clientReady",()=>{
  console.log(`🎵 READY: ${client.user.tag}`);
});

/* ================= COMMAND ================= */
client.on("messageCreate",async message=>{
  if(message.author.bot || !message.guild) return;

  const args = message.content.split(" ");
  const cmd = args[0].toLowerCase();
  const g = getGuild(message.guild.id);

  /* ===== PLAY ===== */
  if(cmd==="!play"){
    const query = args.slice(1).join(" ");
    if(!query) return message.reply("❌ nhập tên bài");

    const vc = message.member.voice.channel;
    if(!vc) return message.reply("❌ vào voice đi");

    g.text = message.channel;
    g.queue.push(query);

    message.reply(`📥 Added: **${query}**`);

    /* 🔥 destroy connection cũ */
    const old = getVoiceConnection(message.guild.id);
    if(old) old.destroy();

    g.connection = joinVoiceChannel({
      channelId: vc.id,
      guildId: message.guild.id,
      adapterCreator: message.guild.voiceAdapterCreator,
      selfDeaf: true
    });

    g.connection.on("stateChange",(oldState,newState)=>{
      console.log(`Voice: ${oldState.status} -> ${newState.status}`);
    });

    try{
      await entersState(g.connection, VoiceConnectionStatus.Ready, 20000);
    }catch(err){
      console.log("❌ VOICE ERROR:", err);

      try{
        console.log("🔁 Retry connect...");
        g.connection.destroy();

        g.connection = joinVoiceChannel({
          channelId: vc.id,
          guildId: message.guild.id,
          adapterCreator: message.guild.voiceAdapterCreator,
          selfDeaf: true
        });

        await entersState(g.connection, VoiceConnectionStatus.Ready, 20000);
      }catch{
        return message.reply("❌ không vào voice được (network lỗi)");
      }
    }

    g.connection.subscribe(g.player);

    if(!g.playing){
      playNext(message.guild.id);
    }
  }

  /* ===== LEAVE ===== */
  if(cmd==="!leave"){
    const connection = getVoiceConnection(message.guild.id);
    if(connection) connection.destroy();
    message.reply("👋 Rời voice");
  }
});

/* ================= ERROR ================= */
process.on("unhandledRejection",console.error);
process.on("uncaughtException",console.error);

/* ================= LOGIN ================= */
client.login(process.env.TOKEN);