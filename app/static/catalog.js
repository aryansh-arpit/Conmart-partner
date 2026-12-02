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