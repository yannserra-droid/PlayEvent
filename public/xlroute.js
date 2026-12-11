/* ---------- Classeur Excel « feuille de route » en couleur (partagé entre l'application et la page partenaires) ---------- */
const XL_DOM={'Sommaire':['1F2A2E','Sommaire'],'Synthèse':['2D5B55','Pilotage'],'Infos':['3F5F8A','Événement'],'Planning':['C2410C','Planning'],'Shifts':['B45309','Horaires'],'Mes horaires':['B45309','Horaires'],'Transferts':['1D6FA3','Logistique'],'Mes transferts':['1D6FA3','Logistique'],'Lieux utiles':['0E7490','Logistique'],'Équipe':['6D28D9','Équipe'],'Prestataires':['047857','Prestataires'],'Devis':['A16207','Finances'],'Hébergement':['7C3AED','Accueil'],'Repas':['BE185D','Accueil'],'Contacts':['475569','Contacts'],'Réglementaire':['B91C1C','Sécurité']};
const XL_ST={Fait:['DCFCE7','166534'],'En cours':['FEF3C7','92400E'],'À faire':['F1F5F9','475569'],Confirmé:['DCFCE7','166534'],'Confirmée':['DCFCE7','166534'],'Validé prod':['DCFCE7','166534'],'Accord envoyé':['DCFCE7','166534'],'Transmis prod':['FEF3C7','92400E'],'Devis reçu':['FEF3C7','92400E'],'Devis demandé':['FEF3C7','92400E'],'À consulter':['F1F5F9','475569'],'À organiser':['FEF3C7','92400E'],Refusé:['FEE2E2','991B1B'],Annulé:['FEE2E2','991B1B'],Reçu:['FEF3C7','92400E'],Demandé:['DBEAFE','1E40AF'],Option:['FEF3C7','92400E']};
const xlTint=(hex,k)=>{const n=parseInt(hex,16),c=[n>>16,n>>8&255,n&255].map(v=>Math.round(v+(255-v)*k));return c.map(v=>v.toString(16).padStart(2,'0')).join('').toUpperCase()};
function xlDom(name){return XL_DOM[name]||['334155','Rubrique']}
async function xlRoute(ExcelJS,data){
  const wb=new ExcelJS.Workbook();wb.creator='Event Slate';wb.created=new Date();wb.title=data.title;
  const F='Aptos',FD='Aptos Display',ink='1F2A2E',mute='64748B',line='E2E8F0';
  const fill=c=>({type:'pattern',pattern:'solid',fgColor:{argb:'FF'+c}});
  const upd=data.updated?new Date(data.updated).toLocaleString('fr-FR',{dateStyle:'long',timeStyle:'short'}):'';
  const S2=data.sheets.filter(s=>s&&s.head&&s.head.length);
  /* Sommaire */
  const so=wb.addWorksheet('Sommaire',{views:[{showGridLines:false}],properties:{tabColor:{argb:'FF1F2A2E'}}});
  so.columns=[{width:3},{width:34},{width:20},{width:16},{width:46}];
  so.mergeCells('B2:E2');Object.assign(so.getCell('B2'),{value:data.title});so.getCell('B2').font={name:FD,size:24,bold:true,color:{argb:'FF'+ink}};so.getRow(2).height=38;
  so.mergeCells('B3:E3');so.getCell('B3').value=[data.subtitle,'Feuille de route'+(upd?' — mise à jour le '+upd:'')].filter(Boolean).join('  ·  ');so.getCell('B3').font={name:F,size:11,color:{argb:'FF'+mute}};
  so.getRow(4).height=8;['B5','C5','D5','E5'].forEach((a,i)=>{const c=so.getCell(a);c.value=['Onglet','Domaine','Lignes','Contenu'][i];c.font={name:F,size:10,bold:true,color:{argb:'FF'+mute}};c.border={bottom:{style:'medium',color:{argb:'FF'+ink}}}});
  S2.forEach((s,i)=>{const [col,dom]=xlDom(s.name),r=so.getRow(6+i);r.height=26;
    const a=r.getCell(2);a.value={text:'  '+s.name,hyperlink:"#'"+s.name.slice(0,31).replace(/'/g,"''")+"'!A1"};a.font={name:F,size:12,bold:true,color:{argb:'FF'+col}};a.fill=fill(xlTint(col,.9));a.border={left:{style:'thick',color:{argb:'FF'+col}}};
    r.getCell(3).value=dom;r.getCell(4).value=s.rows.length;r.getCell(5).value=s.head.slice(0,5).join(', ')+(s.head.length>5?'…':'');
    [3,4,5].forEach(k=>{const c=r.getCell(k);c.font={name:F,size:11,color:{argb:'FF'+(k===5?mute:ink)}};c.alignment={vertical:'middle'};c.border={bottom:{style:'thin',color:{argb:'FF'+line}}}});a.alignment={vertical:'middle'};a.border.bottom={style:'thin',color:{argb:'FF'+line}}});
  const leg=7+S2.length;so.getCell('B'+leg).value='Couleurs des statuts';so.getCell('B'+leg).font={name:F,size:10,bold:true,color:{argb:'FF'+mute}};
  [['Fait / Confirmé','DCFCE7','166534'],['En cours / En attente','FEF3C7','92400E'],['À faire','F1F5F9','475569'],['Refusé / Annulé','FEE2E2','991B1B']].forEach(([t,b,f],i)=>{const c=so.getCell('B'+(leg+1+i));c.value=t;c.font={name:F,size:10,bold:true,color:{argb:'FF'+f}};c.fill=fill(b)});
  so.pageSetup={orientation:'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:.5,right:.5,top:.6,bottom:.6,header:.3,footer:.3}};
  /* Onglets par domaine */
  for(const s of S2){const [col,dom]=xlDom(s.name),n=s.head.length,light=xlTint(col,.88),zebra=xlTint(col,.96);
    const ws=wb.addWorksheet(s.name.slice(0,31),{views:[{state:'frozen',ySplit:4,showGridLines:false}],properties:{tabColor:{argb:'FF'+col}}});
    ws.mergeCells(1,1,1,n);const t=ws.getCell(1,1);t.value=s.name;t.font={name:FD,size:20,bold:true,color:{argb:'FFFFFFFF'}};t.fill=fill(col);t.alignment={vertical:'middle',indent:1};ws.getRow(1).height=36;
    ws.mergeCells(2,1,2,n);const st=ws.getCell(2,1);st.value=data.title+'  ·  '+dom+(upd?'  ·  mise à jour le '+upd:'');st.font={name:F,size:10,color:{argb:'FF'+col}};st.fill=fill(light);st.alignment={vertical:'middle',indent:1};ws.getRow(2).height=20;
    ws.getRow(3).height=6;
    const h=ws.getRow(4);s.head.forEach((x,i)=>{const c=h.getCell(i+1);c.value=x;c.font={name:F,size:10.5,bold:true,color:{argb:'FF'+ink}};c.fill=fill(xlTint(col,.78));c.alignment={vertical:'middle',wrapText:true};c.border={bottom:{style:'medium',color:{argb:'FF'+col}}}});h.height=28;
    s.rows.forEach((r,ri)=>{const row=ws.getRow(5+ri);r.forEach((v,ci)=>{const c=row.getCell(ci+1),hd=s.head[ci]||'';c.value=v===undefined||v===null?'':v;
      c.font={name:F,size:10.5,color:{argb:'FF'+ink},bold:ci===0};c.alignment={vertical:'top',wrapText:true};c.border={bottom:{style:'thin',color:{argb:'FF'+line}}};if(ri%2)c.fill=fill(zebra);
      const k=XL_ST[String(c.value)];if(k){c.fill=fill(k[0]);c.font={name:F,size:10,bold:true,color:{argb:'FF'+k[1]}};c.alignment={vertical:'top',horizontal:'center'}}
      else if(/%$/.test(String(c.value))){const p=parseInt(c.value);const kk=p===100?XL_ST.Fait:p>0?XL_ST['En cours']:XL_ST['À faire'];c.fill=fill(kk[0]);c.font={name:F,size:10,bold:true,color:{argb:'FF'+kk[1]}};c.alignment={vertical:'top',horizontal:'center'}}
      if(/Montant/.test(hd)&&typeof c.value==='number')c.numFmt='#,##0 "€"';
      if(/^(Heure|De|À|Arrivée|Départ)$/.test(hd)&&/^\d{1,2}:\d{2}$/.test(String(c.value)))c.alignment={vertical:'top',horizontal:'center'};
      if(/Téléphone/.test(hd)&&c.value){c.value={text:String(c.value),hyperlink:'tel:'+String(c.value).replace(/[^\d+]/g,'')};c.font={name:F,size:10.5,color:{argb:'FF'+col},underline:false}}
      if(/^(E-mail|Email)$/.test(hd)&&/@/.test(String(c.value))){c.value={text:String(c.value),hyperlink:'mailto:'+c.value};c.font={name:F,size:10.5,color:{argb:'FF'+col}}}});row.height=Math.min(60,Math.max(20,Math.ceil(Math.max(...r.map((v,i)=>String(v??'').length/Math.max(10,Math.min(48,(s.head[i]||'').length+12))))*15)))});
    if(!s.rows.length){ws.mergeCells(5,1,5,n);const c=ws.getCell(5,1);c.value='Rien pour l\'instant.';c.font={name:F,size:10.5,italic:true,color:{argb:'FF'+mute}}}
    s.head.forEach((hd,i)=>{const len=Math.max(hd.length+2,...s.rows.map(r=>String(r[i]??'').length));ws.getColumn(i+1).width=Math.min(48,Math.max(11,len+3))});
    if(s.rows.length)ws.autoFilter={from:{row:4,column:1},to:{row:4,column:n}};
    ws.pageSetup={orientation:n>5?'landscape':'portrait',fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:'4:4',margins:{left:.4,right:.4,top:.5,bottom:.6,header:.3,footer:.3}};
    ws.headerFooter={oddFooter:'&L&8'+data.title.replace(/&/g,'&&')+' — '+s.name+'&R&8Page &P / &N'}}
  return wb.xlsx.writeBuffer()}
