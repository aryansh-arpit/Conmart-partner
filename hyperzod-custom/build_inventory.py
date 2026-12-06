import zipfile,csv,os
from collections import Counter
zip_path='/workspace/product_export_en3.zip'
products=[]
with zipfile.ZipFile(zip_path) as z:
    for n in z.namelist():
        if n.endswith('.csv'):
            with z.open(n) as f:
                for r in csv.DictReader((line.decode('utf-8-sig') for line in f)):
                    img=r.get('PRODUCT.IMAGES','').strip()
                    products.append({'name':r['PRODUCT.NAME'],'type':'product','id':r['PRODUCT.ID'],'image_present':'yes' if img else 'no','image_url':img,'category':r.get('PRODUCT.CATEGORY',''),'notes':'Product export; source file '+n})
categories=['Cement & Binders','Electrical & Lighting','Plumbing & Sanitary','Tiling & Adhesives','Adhesives & Tapes','Paints & Finishes','Furniture & Cabinet Hardware','General Construction Materials','Hand Tools & Hardware','Waterproofing & Sealants','Plywood & Boards','Door & Glass Hardware','Services & Charges','Safety & PPE','Cleaning & Chemicals','Power Tools','CCTV & Networking']
cat_ids={
'Cement & Binders':'6aafeecb22e7f6d3c40421a4',
'Electrical & Lighting':'6aafeecb22e7f6d3c40421ac',
'Plumbing & Sanitary':'6aafeecb22e7f6d3c40421af',
'Tiling & Adhesives':'6aafeecb22e7f6d3c40421b3',
'Adhesives & Tapes':'6aafeecb22e7f6d3c40421b9',
}
for c in categories:
    products.append({'name':c,'type':'category','id':cat_ids.get(c,''),'image_present':'no','image_url':'','category':'','notes':'Category list Image cell blank; no category image observed'})
fields=['name','type','id','image_present','image_url','category','notes']
out='/workspace/conmart_lko_image_inventory.csv'
with open(out,'w',newline='',encoding='utf-8') as f:
    w=csv.DictWriter(f,fieldnames=fields); w.writeheader(); w.writerows(products)
md='/workspace/conmart_lko_image_inventory.md'
with open(md,'w',encoding='utf-8') as f:
    f.write('# CONMART LKO image inventory\n\n')
    f.write(f'- Products: {len([x for x in products if x["type"]=="product"])}; with image URL: {sum(x["image_present"]=="yes" for x in products if x["type"]=="product")}; without: {sum(x["image_present"]=="no" for x in products if x["type"]=="product")}\n')
    f.write(f'- Categories: {len(categories)}; with image observed: 0\n\n')
    f.write('| Name | Type | ID | Image present | Image URL | Category | Notes |\n|---|---|---|---|---|---|---|\n')
    for x in products:
        def esc(v): return (v or '').replace('|','\\|').replace('\n',' ')
        f.write('| '+' | '.join(esc(x[k]) for k in fields)+' |\n')
print(out, len(products)); print(md)
