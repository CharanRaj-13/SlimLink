const express = require("express");
const { z } = require("zod");
const { nanoid } = require("nanoid");
const Url = require("../models/Url");
const Click = require("../models/Click");
const auth = require("../middleware/auth");
const router = express.Router();
const schema = z.object({ originalUrl: z.string().url(), expiresAt: z.string().datetime().nullable().optional(), customAlias: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_-]+$/).refine(v=>!['dashboard','health'].includes(v.toLowerCase()),'This alias is reserved').optional() });
const shortUrl = code => `${(process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, "")}/${code}`;
const statusOf = u => u.expiresAt && u.expiresAt <= new Date() ? "expired" : "active";
router.use(auth);
router.post("/", async (req, res) => {
  const parsed = schema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ status: "error", message: parsed.error.issues[0].message });
  const { originalUrl, customAlias, expiresAt } = parsed.data; const dest = new URL(originalUrl);
  if (!["http:", "https:"].includes(dest.protocol)) return res.status(400).json({ status: "error", message: "Only HTTP and HTTPS destinations are allowed" });
  if (expiresAt && new Date(expiresAt) <= new Date()) return res.status(400).json({ status: "error", message: "Expiration date must be in the future" });
  try { let code = customAlias; if (!code) { for (let i=0;i<5;i++) { const candidate=nanoid(7); if (!await Url.exists({shortCode:candidate})) { code=candidate; break; } } if (!code) return res.status(503).json({ status:"error", message:"Could not generate a unique link. Try again." }); }
    const url = await Url.create({ originalUrl, shortCode: code, expiresAt: expiresAt || null, user: req.user.id });
    return res.status(201).json({ status:"success", url: { ...url.toObject(), shortUrl: shortUrl(url.shortCode), status: statusOf(url) } });
  } catch(e) { if (e.code===11000) return res.status(409).json({status:"error",message:"This short code or alias is already taken"}); return res.status(500).json({status:"error",message:"Unable to create short URL"}); }
});
router.get("/", async (req,res) => {
  const page=Math.max(1,parseInt(req.query.page)||1), limit=Math.min(100,Math.max(1,parseInt(req.query.limit)||20));
  const q=String(req.query.search||"").slice(0,200), filter={user:req.user.id}, clauses=[];
  if(q){const safe=q.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");clauses.push({$or:[{shortCode:new RegExp(safe,"i")},{originalUrl:new RegExp(safe,"i")}]});}
  const now=new Date();if(req.query.status==="expired")clauses.push({expiresAt:{$lte:now}});if(req.query.status==="active")clauses.push({$or:[{expiresAt:null},{expiresAt:{$gt:now}}]});if(clauses.length)filter.$and=clauses;
  const sort={createdAt:{createdAt:-1},clickCount:{clickCount:-1},oldest:{createdAt:1}}[req.query.sort]||{createdAt:-1};
  const [urls,total]=await Promise.all([Url.find(filter).sort(sort).skip((page-1)*limit).limit(limit),Url.countDocuments(filter)]);
  res.json({status:"success",total,page,pages:Math.ceil(total/limit),urls:urls.map(u=>({...u.toObject(),shortUrl:shortUrl(u.shortCode),status:statusOf(u)}))});
});
router.get("/dashboard",async(req,res)=>{const user=req.user.id;const urls=await Url.find({user}).select("_id shortCode originalUrl clickCount expiresAt createdAt").sort({clickCount:-1}).limit(5);const ids=await Url.find({user}).distinct("_id");const now=new Date();const [total,active,clicks,series,recent]=await Promise.all([Url.countDocuments({user}),Url.countDocuments({user,$or:[{expiresAt:null},{expiresAt:{$gt:now}}]}),Url.aggregate([{$match:{user:new (require('mongoose').Types.ObjectId)(user)}},{$group:{_id:null,total:{$sum:"$clickCount"}}}]),Click.aggregate([{$match:{url:{$in:ids},clickedAt:{$gte:new Date(Date.now()-29*86400000)}}},{$group:{_id:{$dateToString:{format:"%Y-%m-%d",date:"$clickedAt"}},clicks:{$sum:1}}},{$sort:{_id:1}}]),Click.find({url:{$in:ids}}).sort({clickedAt:-1}).limit(8).lean()]);res.json({status:"success",analytics:{totalUrls:total,activeUrls:active,expiredUrls:total-active,totalClicks:clicks[0]?.total||0,series,popular:urls.map(u=>({...u.toObject(),shortUrl:shortUrl(u.shortCode)})),recent}})});
router.get("/:shortCode/qr",async(req,res)=>{const u=await Url.findOne({shortCode:req.params.shortCode,user:req.user.id});if(!u)return res.status(404).json({status:"error",message:"URL not found"});try{const QR=require('qrcode');res.type('png').send(await QR.toBuffer(shortUrl(u.shortCode),{width:512,margin:2,dark:'#111111',light:'#ffffff'}))}catch{return res.status(500).json({status:"error",message:"Unable to generate QR code"})}});
router.get("/:shortCode/analytics",async(req,res)=>{const u=await Url.findOne({shortCode:req.params.shortCode,user:req.user.id});if(!u)return res.status(404).json({status:"error",message:"URL not found"});const since=req.query.from?new Date(req.query.from):new Date(Date.now()-30*86400000),until=req.query.to?new Date(req.query.to):new Date();const [clicks,series,referrers,browsers,devices]=await Promise.all([Click.find({url:u._id,clickedAt:{$gte:since,$lte:until}}).sort({clickedAt:-1}).limit(100).lean(),Click.aggregate([{$match:{url:u._id,clickedAt:{$gte:since,$lte:until}}},{$group:{_id:{$dateToString:{format:"%Y-%m-%d",date:"$clickedAt"}},clicks:{$sum:1}}},{$sort:{_id:1}}]),Click.aggregate([{$match:{url:u._id,clickedAt:{$gte:since,$lte:until}}},{$group:{_id:"$referrer",count:{$sum:1}}},{$sort:{count:-1}},{$limit:8}]),Click.aggregate([{$match:{url:u._id,clickedAt:{$gte:since,$lte:until}}},{$group:{_id:"$browser",count:{$sum:1}}},{$sort:{count:-1}}]),Click.aggregate([{$match:{url:u._id,clickedAt:{$gte:since,$lte:until}}},{$group:{_id:"$device",count:{$sum:1}}},{$sort:{count:-1}}])]);res.json({status:"success",url:{...u.toObject(),shortUrl:shortUrl(u.shortCode),status:statusOf(u)},analytics:{clicks,series,referrers,browsers,devices}})});
router.get("/:shortCode",async(req,res)=>{const u=await Url.findOne({shortCode:req.params.shortCode,user:req.user.id});if(!u)return res.status(404).json({status:"error",message:"URL not found"});res.json({status:"success",url:{...u.toObject(),shortUrl:shortUrl(u.shortCode),status:statusOf(u)}})});
router.patch("/:shortCode",async(req,res)=>{
  const parsed=schema.partial().safeParse(req.body);if(!parsed.success)return res.status(400).json({status:"error",message:parsed.error.issues[0].message});
  if(parsed.data.originalUrl){const p=new URL(parsed.data.originalUrl);if(!["http:","https:"].includes(p.protocol))return res.status(400).json({status:"error",message:"Only HTTP and HTTPS destinations are allowed"})}
  const filter={shortCode:req.params.shortCode,user:req.user.id},current=await Url.findOne(filter);if(!current)return res.status(404).json({status:"error",message:"URL not found"});
  if(parsed.data.expiresAt){const nextDate=new Date(parsed.data.expiresAt),unchanged=current.expiresAt&&nextDate.getTime()===current.expiresAt.getTime();if(nextDate<=new Date()&&!unchanged)return res.status(400).json({status:"error",message:"Expiration date must be in the future"})}
  const updates={...parsed.data};if(Object.hasOwn(updates,"expiresAt"))updates.expiresAt=updates.expiresAt?new Date(updates.expiresAt):null;
  const u=await Url.findOneAndUpdate(filter,{$set:updates},{returnDocument:"after",runValidators:true});
  res.json({status:"success",url:{...u.toObject(),shortUrl:shortUrl(u.shortCode),status:statusOf(u)}})
});
router.delete("/:shortCode",async(req,res)=>{const u=await Url.findOneAndDelete({shortCode:req.params.shortCode,user:req.user.id});if(!u)return res.status(404).json({status:"error",message:"URL not found"});await Click.deleteMany({url:u._id});res.json({status:"success",message:"URL deleted"})});
module.exports=router;
