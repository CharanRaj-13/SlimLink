require("dotenv").config();
const express=require("express"), helmet=require("helmet"), cors=require("cors"), rateLimit=require("express-rate-limit"), mongoose=require("mongoose"), UAParser=require("ua-parser-js");
const connectDB=require("./config/db"), Url=require("./models/Url"), Click=require("./models/Click");
const { validateEmailConfiguration }=require("./config/email");
const app=express();
const allowedOrigins=(process.env.FRONTEND_URL||"").split(",").map(value=>{try{return new URL(value.trim()).origin}catch{return null}}).filter(Boolean);
app.set("trust proxy",1); app.use(helmet()); app.use(cors({origin:allowedOrigins,credentials:false})); app.use(express.json({limit:"20kb"}));
app.use("/api",rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:true,legacyHeaders:false}));
app.use("/api/auth",require("./routes/authRoutes")); app.use("/api/urls",require("./routes/urlRoutes"));
app.get("/",(req,res)=>res.json({status:"success",message:"Smart URL Shortener API"}));
app.get("/health",(req,res)=>res.status(mongoose.connection.readyState===1?200:503).json({status:mongoose.connection.readyState===1?"healthy":"unavailable",uptime:process.uptime()}));
app.get("/:shortCode",async(req,res)=>{try{const url=await Url.findOne({shortCode:req.params.shortCode});if(!url)return res.status(404).json({status:"error",message:"Short URL not found"});if(url.expiresAt&&url.expiresAt<=new Date())return res.status(410).json({status:"error",message:"This short URL has expired"});const ua=UAParser(req.get("user-agent")||"");const ref=req.get("referer");
  // Tracking is best-effort; it must never block a valid redirect.
  const tracked=await Promise.allSettled([Url.updateOne({_id:url._id},{$inc:{clickCount:1}}),Click.create({url:url._id,shortCode:url.shortCode,referrer:ref||"Direct",userAgent:req.get("user-agent")||"Unknown",browser:ua.browser.name||"Unknown",operatingSystem:ua.os.name||"Unknown",device:ua.device.type||"desktop"})]);for(const result of tracked)if(result.status==="rejected")console.error("Click tracking failed",result.reason?.message);return res.redirect(302,url.originalUrl);
 }catch(e){console.error("Redirect lookup failed",e.message);return res.status(500).json({status:"error",message:"Unable to redirect"})}});
app.use((err,req,res,next)=>{console.error(err.message);res.status(500).json({status:"error",message:"Unexpected server error"})});
function validateProductionConfig(){
  if(process.env.NODE_ENV!=="production")return;
  const missing=["MONGO_URI","JWT_SECRET","FRONTEND_URL","PUBLIC_BASE_URL","SMTP_HOST","SMTP_PORT","SMTP_SECURE","SMTP_USER","SMTP_PASSWORD","EMAIL_FROM"].filter(key=>!String(process.env[key]||"").trim());
  if(missing.length)throw new Error(`Missing production configuration: ${missing.join(", ")}`);
  for(const key of ["FRONTEND_URL","PUBLIC_BASE_URL"]){
    const values=key==="FRONTEND_URL"?process.env[key].split(",").map(value=>value.trim()):[process.env[key].trim()];
    for(const value of values){let url;try{url=new URL(value)}catch{throw new Error(`${key} must contain an absolute HTTPS origin`)}if(url.protocol!=="https:"||url.pathname!=="/"||url.search||url.hash||url.username||url.password)throw new Error(`${key} must contain an absolute HTTPS origin without a path`)}
  }
  if(process.env.JWT_SECRET.length<32)throw new Error("JWT_SECRET must be at least 32 characters");
  validateEmailConfiguration();
}
const start=async()=>{if(!process.env.MONGO_URI)throw new Error("MONGO_URI is required");if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error("JWT_SECRET must be at least 32 characters");validateProductionConfig();await connectDB();const server=app.listen(process.env.PORT||5000,()=>console.log("Smart URL Shortener API listening"));const shutdown=()=>server.close(()=>mongoose.connection.close().then(()=>process.exit(0)));process.on("SIGTERM",shutdown);process.on("SIGINT",shutdown)};
if(require.main===module)start().catch(e=>{console.error("Startup failed:",e.code==="EMAIL_CONFIG_MISSING"?e.message:e.message);process.exit(1)});
module.exports={app,start};
