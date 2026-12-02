(function () {
  const specs = document.getElementById("spec-rows");
  const addSpec = document.getElementById("add-spec");
  if (specs && addSpec) {
    addSpec.onclick = () => {
      const row = document.createElement("div");
      row.className = "grid-2 spec-row";
      row.innerHTML = '<div><label>Name</label><input name="spec_key"></div><div><label>Value</label><input name="spec_value"></div>';
      specs.appendChild(row);
    };
  }
  const faqs = document.getElementById("faq-rows");
  const addFaq = document.getElementById("add-faq");
  if (!faqs) return;

  function bind(row) {
    const up = row.querySelector("[data-move='-1']");
    const down = row.querySelector("[data-move='1']");
    const remove = row.querySelector("[data-remove]");
    if (up) up.onclick = () => { if (row.previousElementSibling) faqs.insertBefore(row, row.previousElementSibling); };
    if (down) down.onclick = () => { if (row.nextElementSibling) faqs.insertBefore(row.nextElementSibling, row); };
    if (remove) remove.onclick = () => { if (faqs.children.length > 1) row.remove(); };
  }
  Array.from(faqs.children).forEach(bind);
  if (addFaq) {
    addFaq.onclick = () => {
      const row = document.createElement("article");
      row.className = "line faq-row";
      row.innerHTML = '<label>Question</label><input name="faq_question"><label>Answer</label><textarea name="faq_answer"></textarea><p class="actions"><button class="btn quiet" type="button" data-move="-1">Up</button><button class="btn quiet" type="button" data-move="1">Down</button><button class="btn quiet" type="button" data-remove>Remove</button></p>';
      faqs.appendChild(row);
      bind(row);
    };
  }
})();

(function () {
  const grid = document.getElementById("photo-grid");
  const form = document.getElementById("photo-form");
  const input = document.getElementById("new-photos");
  const preview = document.getElementById("photo-preview");
  const dialog = document.getElementById("delete-product");
  const open = document.getElementById("open-delete");
  const close = document.getElementById("close-delete");
  if (open && dialog) open.onclick = () => dialog.showModal();
  if (close && dialog) close.onclick = () => dialog.close();
  if (!grid || !form) return;

  function bind(card) {
    const up = card.querySelector("[data-move='-1']");
    const down = card.querySelector("[data-move='1']");
    const remove = card.querySelector("[data-remove]");
    if (up) up.onclick = () => { if (card.previousElementSibling) grid.insertBefore(card, card.previousElementSibling); };
    if (down) down.onclick = () => { if (card.nextElementSibling) grid.insertBefore(card.nextElementSibling, card); };
    if (remove) remove.onclick = () => card.remove();
  }
  Array.from(grid.querySelectorAll(".photo-card")).forEach(bind);

  const compressed = [];
  if (input && preview) {
    input.addEventListener("change", async () => {
      preview.innerHTML = "";
      compressed.length = 0;
      for (const file of input.files || []) {
        const smaller = await shrink(file);
        compressed.push(smaller);
        const card = document.createElement("article");
        card.className = "photo-card";
        const img = document.createElement("img");
        img.src = URL.createObjectURL(smaller);
        img.alt = "Preview";
        card.appendChild(img);
        preview.appendChild(card);
      }
    });
  }

  form.addEventListener("submit", (event) => {
    const manifest = Array.from(grid.querySelectorAll(".photo-card[data-url]")).map((card) => ({ file_url: card.dataset.url }));
    compressed.forEach((_file, index) => manifest.push({ new: index }));
    document.getElementById("photo-manifest").value = JSON.stringify(manifest);
    if (!compressed.length) return;
    event.preventDefault();
    const body = new FormData(form);
    body.delete("photo");
    compressed.forEach((file) => body.append("photo", file, "photo.jpg"));
    fetch(form.action, { method: "POST", body, redirect: "follow" }).then((response) => {
      window.location = response.url;
    });
  });

  function shrink(file) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => {
        const max = 1024;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
          resolve(new File([blob || file], "photo.jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.82);
      };
      image.onerror = () => resolve(file);
      image.src = URL.createObjectURL(file);
    });
  }
})();