(function () {
  const root = document.getElementById("lines");
  if (!root) return;
  const boot = JSON.parse(document.getElementById("bill-boot").textContent);
  const lines = boot.lines.length ? boot.lines : [blank()];
  const form = document.getElementById("bill-form");
  let timer = null;

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function blank() {
    return { description: "", batch_no: "", hsn: "", qty: "1", unit: "Pcs", rate: "", discount_pct: "0", gst: "18", stock: true, product_id: "", sku: "", product_name: "", stock_seeded: false, seeded_units: 0 };
  }

  function render() {
    root.innerHTML = "";
    lines.forEach((line, index) => root.appendChild(card(line, index)));
    schedule();
  }

  function card(line, index) {
    const node = document.createElement("article");
    node.className = "line";
    node.innerHTML = `
      <div class="line-top">
        <strong>Item ${index + 1}</strong>
        <button type="button" class="btn quiet remove">Remove</button>
      </div>
      <label>Description · माल</label>
      <div class="search">
        <input class="desc" type="search" name="cm_bill_find_${index}" value="${esc(line.description)}" placeholder="Search name or SKU, or type the supplier’s text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-autocomplete="list">
        <div class="results" hidden></div>
      </div>
      <p class="small link"></p>
      <div class="grid-3">
        <div><label>Batch no.</label><input class="batch" value="${esc(line.batch_no)}"></div>
        <div><label>HSN/SAC</label><input class="hsn" value="${esc(line.hsn)}"></div>
        <div><label>Unit</label><input class="unit" value="${esc(line.unit || "Pcs")}"></div>
      </div>
      <div class="grid-3">
        <div><label>Qty</label><input class="qty" inputmode="decimal" value="${esc(line.qty)}"></div>
        <div><label>Rate ₹</label><input class="rate" inputmode="decimal" value="${esc(line.rate)}"></div>
        <div><label>Disc %</label><input class="disc" inputmode="decimal" value="${esc(line.discount_pct || "0")}"></div>
      </div>
      <div class="grid-2">
        <div><label>GST %</label>
          <select class="gst">
            ${[0, 5, 12, 18, 28].map((rate) => `<option value="${rate}" ${Number(line.gst) === rate ? "selected" : ""}>${rate}</option>`).join("")}
          </select>
        </div>
        <div><label>Stock</label>
          <select class="stock">
            <option value="1" ${line.stock !== false && line.product_id ? "selected" : ""}>Linked to live stock</option>
            <option value="0" ${line.stock === false || !line.product_id && line.description ? "selected" : ""}>Not stocked</option>
          </select>
        </div>
      </div>
      <div class="actions">
        <button type="button" class="btn quiet create">Create new product</button>
      </div>`;
    const desc = node.querySelector(".desc");
    const results = node.querySelector(".results");
    node.querySelector(".remove").onclick = () => { lines.splice(index, 1); if (!lines.length) lines.push(blank()); render(); };
    node.querySelector(".create").onclick = () => openCreate(index);
    ["batch", "hsn", "unit", "qty", "rate", "disc"].forEach((cls) => {
      node.querySelector("." + cls).addEventListener("input", (event) => {
        const key = { batch: "batch_no", hsn: "hsn", unit: "unit", qty: "qty", rate: "rate", disc: "discount_pct" }[cls];
        lines[index][key] = event.target.value;
        schedule();
      });
    });
    node.querySelector(".gst").onchange = (event) => { lines[index].gst = event.target.value; schedule(); };
    node.querySelector(".stock").onchange = (event) => {
      lines[index].stock = event.target.value === "1";
      if (!lines[index].stock) lines[index].product_id = "";
      paintLink(node, lines[index]);
      schedule();
    };
    let searchTimer = null;
    desc.addEventListener("input", () => {
      lines[index].description = desc.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => search(desc.value, results, index, node), 180);
      schedule();
    });
    desc.addEventListener("change", () => suggest(index, node));
    paintLink(node, line);
    return node;
  }

  function paintLink(node, line) {
    const box = node.querySelector(".link");
    if (!line.stock || node.querySelector(".stock").value === "0") {
      box.textContent = "Not stocked · stock will not change";
      return;
    }
    const stock = line.live_stock == null || line.live_stock === "" ? "—" : line.live_stock;
    box.textContent = line.product_id ? `Linked · ${line.sku || ""} ${line.product_name || line.product_id} · ${stock} in stock` : "Not linked yet. Search the live list.";
  }

  async function search(query, results, index, node) {
    if (!query || query.length < 2) { results.hidden = true; return; }
    const response = await fetch("/purchase/products/search?q=" + encodeURIComponent(query));
    const data = await response.json();
    results.innerHTML = "";
    (data.products || []).forEach((product) => {
      const button = document.createElement("button");
      button.type = "button";
      const stockLabel = product.stock == null ? "—" : product.stock;
      button.textContent = `${product.sku || "—"} · ${product.name} · ${stockLabel} in stock`;
      button.onclick = () => {
        const line = lines[index];
        line.product_id = product.product_id;
        line.sku = product.sku || "";
        line.product_name = product.name;
        line.live_stock = product.stock;
        line.stock = true;
        line.description = line.description || product.name;
        if (!line.rate && product.price != null) line.rate = String(product.price);
        if (product.hsn) line.hsn = product.hsn;
        if (product.gst != null) line.gst = String(product.gst);
        line.unit = product.unit || line.unit;
        results.hidden = true;
        render();
      };
      results.appendChild(button);
    });
    results.hidden = !(data.products || []).length;
  }

  async function suggest(index, node) {
    const supplier = document.getElementById("supplier_id").value;
    const line = lines[index];
    if (!supplier || !line.description || line.product_id) return;
    const response = await fetch(`/purchase/mappings?supplier_id=${supplier}&q=${encodeURIComponent(line.description)}`);
    const data = await response.json();
    if (!data.match) return;
    line.product_id = data.match.product_id;
    line.sku = data.match.sku || "";
    line.product_name = data.match.name || "";
    line.stock = true;
    if (data.match.hsn && !line.hsn) line.hsn = data.match.hsn;
    render();
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(preview, 250);
  }

  async function preview() {
    const body = new FormData(form);
    body.set("lines_json", JSON.stringify(lines));
    body.set("action", "preview");
    const response = await fetch("/purchase/bills/preview", { method: "POST", body });
    const data = await response.json();
    const box = document.getElementById("live-totals");
    if (!data.ok) { box.textContent = data.error || ""; return; }
    box.innerHTML = `<div>Taxable ${data.taxable}</div><div>CGST ${data.cgst} · SGST ${data.sgst} · IGST ${data.igst}</div><div>Round off ${data.round_off}</div><div class="grand">${data.grand}</div><div class="words">${data.words}</div><div class="small muted">${data.tax_split === "igst" ? "Inter-state · IGST" : "Intra-state · CGST + SGST"}</div>`;
    const dock = document.getElementById("dock-grand");
    if (dock) dock.textContent = data.grand;
  }

  function openCreate(index) {
    const dialog = document.getElementById("create-product");
    const line = lines[index];
    dialog.querySelector("[name=name]").value = line.description || "";
    dialog.querySelector("[name=price_buy]").value = line.rate || "";
    dialog.querySelector("[name=hsn]").value = line.hsn || "";
    dialog.querySelector("[name=unit]").value = line.unit || "Pcs";
    dialog.querySelector("[name=gst]").value = line.gst || "18";
    dialog.querySelector("[name=initial_qty]").value = line.qty || "1";
    dialog.returnValue = "";
    dialog.showModal();
    dialog.onclose = async () => {
      if (dialog.returnValue !== "save") return;
      const body = new FormData(dialog.querySelector("form"));
      body.set("response", "json");
      body.set("csrf", boot.csrf);
      const response = await fetch("/purchase/products/create", { method: "POST", body, headers: { Accept: "application/json" } });
      const data = await response.json();
      if (!data.ok) { alert(data.error || "Could not create"); return; }
      line.product_id = data.product_id;
      line.sku = data.sku;
      line.product_name = data.name;
      line.stock = true;
      line.stock_seeded = data.stock_seeded;
      line.seeded_units = data.seeded_units || 0;
      line.description = line.description || data.name;
      render();
    };
  }

  document.getElementById("add-line").onclick = () => { lines.push(blank()); render(); };
  form.addEventListener("submit", () => {
    document.getElementById("lines_json").value = JSON.stringify(lines);
  });
  render();
})();

(function () {
  function arm(input) {
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("spellcheck", "false");
    if (!input.getAttribute("type") || input.getAttribute("type") === "text") input.type = "search";
  }

  document.querySelectorAll("[data-live-pick]").forEach((input) => {
    const wrap = input.closest(".search");
    if (!wrap) return;
    arm(input);
    const results = wrap.querySelector(".results");
    const line = input.closest(".line") || wrap;
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => lookup(input.value, results, line), 180);
    });
  });

  document.querySelectorAll("[data-catalog-suggest]").forEach((input) => {
    const wrap = input.closest(".search");
    if (!wrap) return;
    arm(input);
    const results = wrap.querySelector(".results");
    const mode = input.getAttribute("data-suggest-mode") || "open";
    let timer = null;
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => suggest(input.value, results, input, mode), 180);
    });
  });

  async function suggest(query, results, input, mode) {
    if (!results) return;
    if (!query || query.trim().length < 2) {
      results.hidden = true;
      return;
    }
    const response = await fetch("/purchase/products/search?q=" + encodeURIComponent(query.trim()));
    const data = await response.json();
    results.innerHTML = "";
    (data.products || []).forEach((product) => {
      const button = document.createElement("button");
      button.type = "button";
      const stock = product.stock == null ? "—" : product.stock;
      button.textContent = `${product.sku || "—"} · ${product.name} · ${stock} in stock`;
      button.onclick = () => {
        if (mode === "filter") {
          input.value = product.sku || product.name || "";
          results.hidden = true;
          const form = input.closest("form");
          if (form) form.requestSubmit();
          return;
        }
        window.location.href = "/purchase/catalog/" + encodeURIComponent(product.product_id) + "?tab=details";
      };
      results.appendChild(button);
    });
    results.hidden = !(data.products || []).length;
  }

  async function lookup(query, results, line) {
    if (!results) return;
    if (!query || query.trim().length < 2) {
      results.hidden = true;
      return;
    }
    const response = await fetch("/purchase/products/search?q=" + encodeURIComponent(query.trim()));
    const data = await response.json();
    results.innerHTML = "";
    (data.products || []).forEach((product) => {
      const button = document.createElement("button");
      button.type = "button";
      const stock = product.stock == null ? "—" : product.stock;
      button.textContent = `${product.sku || "—"} · ${product.name} · ${stock} in stock`;
      button.onclick = () => {
        const set = (name, value) => {
          const field = line.querySelector(`[name="${name}"]`);
          if (field) field.value = value;
        };
        set("product_id", product.product_id);
        set("sku", product.sku || "");
        set("description", product.name || "");
        const rate = line.querySelector("[name=rate]");
        if (rate && !rate.value && product.last_rate != null) rate.value = String(product.last_rate);
        set("hsn", product.hsn || line.querySelector("[name=hsn]")?.value || "");
        set("unit", product.unit || "piece");
        const note = line.querySelector(".live-note");
        if (note) note.textContent = `${product.sku || "Item"} · ${stock} in stock`;
        results.hidden = true;
      };
      results.appendChild(button);
    });
    results.hidden = !(data.products || []).length;
  }
})();
