const {chromium}=require('/workspace/blinkit/pw/node_modules/playwright');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1050,height:600},deviceScaleFactor:1});
await p.goto('file:///workspace/conmart-partner/src/card.html');await p.waitForTimeout(500);
await p.screenshot({path:'/workspace/conmart-partner/partner-card.png'});await b.close();})();
