import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { customerRequest } from '../services/customer';

const C = createContext(null);
const sessionUser = user => user ? {
  id:user.id, email:user.email, confirmed_at:user.emailVerifiedAt, email_confirmed_at:user.emailVerifiedAt,
  user_metadata:user.profile || {}, app_metadata:{ provider:'center-vision' },
} : null;
let callback;
async function bootstrap() {
  const token = new URLSearchParams(window.location.hash.slice(1)).get('account_action');
  if (!token) return customerRequest('session');
  if (!callback || callback.token !== token) {
    callback = { token, promise:customerRequest('redeem',{ body:{token} }).then(result => {
      const url = new URL(window.location.href);
      url.hash = '';
      if (result.requiresPassword) url.searchParams.set('mode','reset-password');
      else url.searchParams.set('verified','1');
      window.location.replace(url.pathname + url.search);
      return result;
    }).finally(()=>{ callback = null; }) };
  }
  return callback.promise;
}
export function AuthProvider({ children }) {
  const [user,setUser] = useState(null);
  const [loading,setLoading] = useState(true);
  const [available,setAvailable] = useState(true);
  const [recovering,setRecovering] = useState(false);
  const refresh = useCallback(async () => {
    const data = await customerRequest('session');
    setUser(sessionUser(data.user));
    setRecovering(Boolean(data.requiresPassword));
    setAvailable(true);
    return data;
  },[]);
  useEffect(() => {
    let active = true;
    bootstrap().then(data => {
      if (active) { setUser(sessionUser(data.user)); setRecovering(Boolean(data.requiresPassword)); }
    }).catch(()=>{ if(active)setAvailable(false); }).finally(()=>{ if(active)setLoading(false); });
    const sync = () => { if(document.visibilityState==='visible') refresh().catch(()=>{}); };
    document.addEventListener('visibilitychange',sync);
    return () => { active=false; document.removeEventListener('visibilitychange',sync); };
  },[refresh]);
  const api = useMemo(() => {
    const perform = async (action, body, expectedUser) => {
      try {
        const result = await customerRequest(action,{body,userId:expectedUser});
        let next = null;
        if (result.user) { next=sessionUser(result.user); setUser(next); setRecovering(false); }
        if (action==='logout' || action==='delete-account') { setUser(null); setRecovering(false); }
        setAvailable(true);
        return { data:{ ...result, session:next ? {user:next} : null }, error:null };
      } catch (error) { return {data:null,error}; }
    };
    return { user, session:user ? {user} : null, loading, configured:true, cloudConfigured:available, recovering,
      refresh, signIn:(email,password)=>perform('login',{email,password}),
      signUp:(email,password,metadata)=>perform('register',{email,password,name:metadata?.display_name || metadata?.fullName}),
      resendVerification:email=>perform('resend',{email}), reset:email=>perform('recover',{email}),
      updatePassword:password=>perform(recovering?'redeem':'password',{password},user?.id),
      updateEmail:email=>perform('change-email',{email},user?.id),
      updateMetadata:async metadata=>{
        try {
          const { fullName, full_name, ...fields }=metadata;
          if(!fields.display_name && (fullName||full_name)) fields.display_name=fullName||full_name;
          const profile=await customerRequest('profile',{body:fields,userId:user?.id});
          setUser(current=>current ? {...current,user_metadata:profile} : null);
          return { data:{user},error:null };
        } catch(error) {return {data:null,error};}
      },
      signOut:()=>perform('logout',{}),
      deleteAccount:async()=>{ const r=await perform('delete-account',{},user?.id); if(r.error)throw r.error; },
    };
  },[user,loading,available,recovering,refresh]);
  return <C.Provider value={api}>{children}</C.Provider>;
}
export const useAuth = () => useContext(C);
