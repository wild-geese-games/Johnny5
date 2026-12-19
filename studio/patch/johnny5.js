// Johnny 5 bridge for the Humanoit editor.
// Added to the pinned Humanoit snapshot by studio/build-studio.mjs. MIT licence.
//
// When the editor runs inside the Johnny 5 app, the app's preload exposes
// window.johnny5Studio. This module adds a "Use for Johnny 5" button and
// answers the app's requests by calling the editor's own automation API,
// so the user never has to export or move files themselves.
import {runEditorCommand} from './editor.js'

const style=`
#j5-use{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:8px;
  padding:11px 18px;border:0;border-radius:999px;font:600 14px/1 system-ui,sans-serif;color:#fff;
  background:#2563eb;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer}
#j5-use:hover{background:#1d4ed8}
#j5-use[disabled]{opacity:.6;cursor:progress}
#j5-use .dot{width:8px;height:8px;border-radius:50%;background:#86efac}
`

export function installJohnny5(ctx){
  const host=globalThis.johnny5Studio
  if(!host)return
  let busy=false
  const button=document.createElement('button')
  button.id='j5-use'
  button.type='button'
  button.title='Save this character and show it as your Johnny 5 avatar'
  button.innerHTML='<span class="dot"></span><span class="label">Use for Johnny 5</span>'
  const label=button.querySelector('.label')
  const css=document.createElement('style')
  css.textContent=style
  document.head.append(css)
  document.body.append(button)

  async function use(){
    if(busy)throw Error('Already saving the character.')
    busy=true
    button.disabled=true
    label.textContent='Saving…'
    try{return await useCharacter(ctx,host)}
    finally{
      busy=false
      button.disabled=false
      label.textContent='Use for Johnny 5'
    }
  }
  button.addEventListener('click',()=>use().catch(e=>ctx.notify(e?.message||String(e),true)))

  host.onRequest(async({id,op,args})=>{
    try{
      let result
      if(op==='use-character')result=await use()
      else if(op==='command')result=await runEditorCommand(ctx,'control',args.name,args.input??{},{files:true,capture:false})
      else if(op==='state')result={loading:!!ctx.loading,engine:ctx.s?.engine??null,name:ctx.s?.name??null}
      else throw Error('Unknown request.')
      host.reply(id,{result})
    }catch(e){
      host.reply(id,{error:e?.message||String(e)})
    }
  })
  host.ready()
}

async function useCharacter(ctx,host){
  if(ctx.loading)throw Error('Wait for the editor to finish loading.')
  if(!ctx.s)throw Error('Open or create a character first.')
  // The game-ready preset carries the ARKit face shapes and a Mixamo skeleton.
  // Other engines only support the plain rigged GLB.
  const kind=ctx.s.engine==='epic'?'game':'glb'
  const {exportAsset}=await import('../app/export.js')
  let out=null,failure=null
  await ctx.task('Preparing your character for Johnny 5…',async()=>{
    try{
      await exportAsset(ctx,kind,(data,suggested)=>{
        out={bytes:data instanceof Uint8Array?data:new Uint8Array(data),name:ctx.s.name||suggested}
        return true
      })
    }catch(e){failure=e}
  })
  if(failure)throw failure
  // Declining the export terms or the hair notice ends here without a file.
  if(!out)return {cancelled:true}
  const saved=await host.saveCharacter(out.bytes,out.name)
  ctx.notify('Johnny 5 is now using this character.')
  return saved
}
