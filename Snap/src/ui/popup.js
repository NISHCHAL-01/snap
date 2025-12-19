// SNAP Popup Script
function sendMessage(msg){return new Promise(r=>chrome.runtime.sendMessage(msg,res=>r(res)))}
async function getSettings(){const res=await sendMessage({type:'getSettings'});return res?.settings}
async function setSettings(patch){await sendMessage({type:'setSettings',patch});}

function withActiveTab(fn){chrome.tabs.query({active:true,currentWindow:true},tabs=>{const tab=tabs[0]; if(tab?.id) fn(tab.id);});}

// Ensure content script is available on the page, then send a message
function sendToContent(tabId, msg){
  try {
    chrome.tabs.sendMessage(tabId, msg, () => {
      if (chrome.runtime.lastError) {
        // Likely the content script isn't injected yet (existing tab before install)
        chrome.scripting.executeScript({ target: { tabId }, files: ['content/content-script.js'] }, () => {
          chrome.tabs.sendMessage(tabId, msg);
        });
      }
    });
  } catch (e) {
    // Fallback attempt injection then send
    chrome.scripting.executeScript({ target: { tabId }, files: ['content/content-script.js'] }, () => {
      chrome.tabs.sendMessage(tabId, msg);
    });
  }
}

document.addEventListener('DOMContentLoaded', async ()=>{
  // Proactively ensure content script is present on the active tab
  withActiveTab(tabId=> sendToContent(tabId, { type: 'ping' }));

  const s = await getSettings();
  document.getElementById('lang').value = s.language;
  [...document.querySelectorAll('input[name=uimode]')].forEach(r=>{r.checked = (r.value === s.uiMode)});
  document.getElementById('easy').checked = s.easyRead;
  document.getElementById('dys').checked = s.dyslexiaFont;
  document.getElementById('contrast').checked = s.highContrast;
  document.getElementById('focus').checked = s.focusMode;
  document.getElementById('ruler').checked = s.readingRuler;
  document.getElementById('size').value = s.fontScale;

  document.getElementById('lang').addEventListener('change', e=> setSettings({language:e.target.value}));
  document.querySelectorAll('input[name=uimode]').forEach(el=> el.addEventListener('change', e=> setSettings({uiMode:e.target.value})));
  document.getElementById('easy').addEventListener('change', e=> setSettings({easyRead:e.target.checked}));
  document.getElementById('dys').addEventListener('change', e=> setSettings({dyslexiaFont:e.target.checked}));
  document.getElementById('contrast').addEventListener('change', e=> setSettings({highContrast:e.target.checked}));
  document.getElementById('focus').addEventListener('change', e=> setSettings({focusMode:e.target.checked}));
  document.getElementById('ruler').addEventListener('change', e=> setSettings({readingRuler:e.target.checked}));
  document.getElementById('size').addEventListener('input', e=> setSettings({fontScale:parseFloat(e.target.value)}));

  function ai(actionType, payload={}){
    withActiveTab(tabId=> sendToContent(tabId, {type:'aiProxy', actionType, payload}));
    // Also route via background so popup UI can use the result if needed later
    sendMessage({type:'aiRequest', actionType, payload});
  }

  document.getElementById('open-overlay').addEventListener('click', ()=>{
    withActiveTab(tabId=> {
      // Always re-inject latest content script before toggling overlay
      chrome.scripting.executeScript({ target: { tabId }, files: ['content/content-script.js'] }, () => {
        sendToContent(tabId, { type: 'toggleOverlay' });
      });
    });
  });
  document.getElementById('simplify').addEventListener('click', ()=> ai('simplify'));
  document.getElementById('explain').addEventListener('click', ()=> ai('explain'));
  document.getElementById('summarize').addEventListener('click', ()=> ai('summarize'));
  document.getElementById('expand').addEventListener('click', ()=> ai('expand'));
  document.getElementById('translate').addEventListener('click', ()=>{
    const lang = document.getElementById('translate-lang').value; ai('translate', {lang});
  });

  document.getElementById('read').addEventListener('click', ()=>{
    const rate = parseFloat(document.getElementById('rate').value);
    const pitch = parseFloat(document.getElementById('pitch').value);
    withActiveTab(tabId=> sendToContent(tabId, { type:'tts', cmd:'start', rate, pitch }));
  });
  document.getElementById('stop').addEventListener('click', ()=>{
    withActiveTab(tabId=> sendToContent(tabId, { type:'tts', cmd:'stop' }));
  });
});
