function sendMessage(msg){return new Promise(r=>chrome.runtime.sendMessage(msg,res=>r(res)))}
async function getSettings(){const res=await sendMessage({type:'getSettings'});return res?.settings}
async function setSettings(patch){const res=await sendMessage({type:'setSettings',patch});return res?.settings}

document.addEventListener('DOMContentLoaded', async ()=>{
  const s = await getSettings();
  const provider = document.getElementById('provider');
  const apiKey = document.getElementById('apiKey');
  const model = document.getElementById('model');
  const maxTokens = document.getElementById('maxTokens');
  const privacy = document.getElementById('privacy');
  const status = document.getElementById('status');

  provider.value = s.aiProvider;
  apiKey.value = s.geminiApiKey || '';
  model.value = s.geminiModel || 'gemini-1.5-flash';
  maxTokens.value = s.maxTokens || 512;
  privacy.checked = !!s.privacyOnlySelectedText;

  document.getElementById('save').addEventListener('click', async ()=>{
    const key = (apiKey.value || '').trim();
    const nextProvider = key ? 'gemini' : provider.value;
    const saved = await setSettings({
      aiProvider: nextProvider,
      geminiApiKey: key,
      geminiModel: model.value,
      maxTokens: parseInt(maxTokens.value, 10),
      privacyOnlySelectedText: privacy.checked
    });
    provider.value = saved.aiProvider;
    status.textContent = key ? 'Saved — Provider set to Gemini' : 'Saved';
    setTimeout(()=> status.textContent='', 1800);
  });
});
