(() => {
  if (window !== top || window.__echoFiles) return;
  let current, state;
  const release = id => {
    if (current && current.id === id) { current=null; state=null; }
  };
  const offer = async (url, suggested) => {
    if (current) return;
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
    const item = current = {id};
    try {
      // Start the read before the site revokes its object URL.
      item.blob = await fetch(url).then(r => r.blob());
      if (current !== item) return;
      const request = JSON.stringify({id, name:suggested || 'download', type:item.blob.type, size:item.blob.size});
      if (window.EchoFileRequest) EchoFileRequest.postMessage(request);
      else if (prompt('__ECHO_SAVE__',request) !== 'ok') release(id);
      setTimeout(() => { if (!item.used) release(id); }, 300000);
    } catch(e) { release(id); alert('无法读取网页生成的文件，请重新下载'); }
  };
  window.__echoFiles = {
    offer, release,
    read(id,offset) {
      const f=current;
      if (!f || !f.blob || id!==f.id) return 'error';
      f.used=true;
      if (!state || state.offset!==offset) {
        const s=state={offset,result:'wait'};
        const reader=new FileReader();
        reader.onload=()=>{s.result=reader.result.split(',')[1] || 'error';};
        reader.onerror=()=>{s.result='error';};
        reader.readAsDataURL(f.blob.slice(offset,offset+196608));
      }
      return state.result;
    }
  };
  document.addEventListener('click', event=>{
    const a=event.target && event.target.closest && event.target.closest('a[href]');
    if (!a || !/^(blob:|data:)/i.test(a.href) || !a.hasAttribute('download')) return;
    event.preventDefault();
    offer(a.href,a.download);
  },true);
})();
