import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const sha = x => createHash('sha256').update(x).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const providers = new Set(['youtube','tiktok','instagram','facebook','x']);
const validSubject = s => typeof s === 'string' && s.length > 0 && s.length <= 200 && !/[\x00-\x1f]/.test(s);
const aad = (subject,provider,kind) => Buffer.from(JSON.stringify([subject,provider,kind]));

// Internal module ONLY. The caller must derive subject from a verified first-party session,
// never from a body, query parameter or untrusted header. No HTTP routes are enabled here.
export class SecureStore {
  constructor(path,key,{clock=Date.now}={}) {
    if (!Buffer.isBuffer(key)||key.length!==32) throw new Error('A 32-byte server encryption key is required');
    if (typeof path!=='string'||!path) throw new Error('A private persistent database path is required');
    this.key=Buffer.from(key); this.clock=clock; this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS oauth_states(hash TEXT PRIMARY KEY, subject TEXT NOT NULL, session_hash TEXT NOT NULL, provider TEXT NOT NULL, redirect TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS connections(subject TEXT NOT NULL, provider TEXT NOT NULL, encrypted TEXT NOT NULL, PRIMARY KEY(subject,provider));
      CREATE TABLE IF NOT EXISTS quotas(day TEXT PRIMARY KEY, calls INTEGER NOT NULL);`);
  }
  close(){ this.db.close(); this.key.fill(0); }
  check(subject,provider){if(!validSubject(subject)||!providers.has(provider)) throw new Error('Invalid verified subject or provider');}
  seal(value,subject,provider,kind) {
    const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',this.key,iv); cipher.setAAD(aad(subject,provider,kind));
    const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
    return [iv,cipher.getAuthTag(),encrypted].map(b=>b.toString('base64url')).join('.');
  }
  open(sealed,subject,provider,kind){
    const [iv,tag,data]=sealed.split('.').map(x=>Buffer.from(x,'base64url'));
    const decipher=createDecipheriv('aes-256-gcm',this.key,iv); decipher.setAAD(aad(subject,provider,kind)); decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8'));
  }
  begin(subject,sessionId,provider,redirect){
    this.check(subject,provider); if(typeof sessionId!=='string'||sessionId.length<32||sessionId.length>200) throw new Error('Verified session ID required'); const url=new URL(redirect);
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!==`/oauth/${provider}/callback`) throw new Error('Invalid exact callback');
    const state=random(), verifier=random(), now=this.clock();
    this.db.prepare('DELETE FROM oauth_states WHERE expires<=?').run(now);
    this.db.prepare('INSERT INTO oauth_states VALUES (?,?,?,?,?,?,?)').run(sha(state),subject,sha(sessionId),provider,redirect,this.seal(verifier,subject,provider,'pkce'),now+600000);
    return {state,challenge:sha(verifier),method:'S256'};
  }
  consume(subject,sessionId,provider,redirect,state){
    this.check(subject,provider); if(typeof sessionId!=='string'||sessionId.length<32||sessionId.length>200)return null; if(typeof state!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(state)) return null;
    // A single DELETE ... RETURNING atomically consumes a state only for the correct session identity and provider.
    const row=this.db.prepare('DELETE FROM oauth_states WHERE hash=? AND subject=? AND session_hash=? AND provider=? AND redirect=? AND expires>? RETURNING verifier').get(sha(state),subject,sha(sessionId),provider,redirect,this.clock());
    return row?this.open(row.verifier,subject,provider,'pkce'):null;
  }
  saveConnection(subject,provider,token){
    this.check(subject,provider);
    if(!token||typeof token.access_token!=='string'||!token.access_token||token.access_token.length>12000||!Number.isSafeInteger(token.expiresAt)||token.expiresAt<=this.clock()) throw new Error('Invalid token or expiry');
    if(token.refresh_token!==undefined&&(typeof token.refresh_token!=='string'||!token.refresh_token||token.refresh_token.length>12000)) throw new Error('Invalid refresh token');
    const clean={access_token:token.access_token,expiresAt:token.expiresAt,...(token.refresh_token?{refresh_token:token.refresh_token}:{})};
    this.db.prepare('INSERT INTO connections VALUES (?,?,?) ON CONFLICT(subject,provider) DO UPDATE SET encrypted=excluded.encrypted').run(subject,provider,this.seal(clean,subject,provider,'token'));
  }
  // Server-internal only: never serialize this result in a client response.
  readConnection(subject,provider){this.check(subject,provider); const row=this.db.prepare('SELECT encrypted FROM connections WHERE subject=? AND provider=?').get(subject,provider); return row?this.open(row.encrypted,subject,provider,'token'):null;}
  eraseConnection(subject,provider){this.check(subject,provider); this.db.prepare('DELETE FROM connections WHERE subject=? AND provider=?').run(subject,provider); this.db.prepare('DELETE FROM oauth_states WHERE subject=? AND provider=?').run(subject,provider);}
  eraseSubject(subject){if(!validSubject(subject)) throw new Error('Invalid subject'); this.db.exec('BEGIN IMMEDIATE'); try{this.db.prepare('DELETE FROM connections WHERE subject=?').run(subject); this.db.prepare('DELETE FROM oauth_states WHERE subject=?').run(subject); this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
  reservePublicRead(max=100){if(!Number.isSafeInteger(max)||max<1||max>100) throw new Error('Invalid pilot quota');
    // YouTube quota resets at midnight Pacific time, including daylight saving.
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(this.clock()));
    return !!this.db.prepare('INSERT INTO quotas VALUES (?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<? RETURNING calls').get(day,max);
  }
}
