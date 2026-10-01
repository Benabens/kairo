(() => {
  const nav = document.getElementById("nav");
  const onScroll = () => nav && nav.classList.toggle("is-scrolled", window.scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();
  const form = document.querySelector(".form");
  if (form) {
    const msg = form.parentElement.querySelector(".form-msg");
    const input = form.elements.email;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const email = input.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        input.setAttribute("aria-invalid", "true");
        msg.textContent = "Entre une adresse email valide, par exemple prenom@epfl.ch.";
        input.focus();
        return;
      }
      input.removeAttribute("aria-invalid");
      msg.textContent = "C’est noté. (Maquette : rien n’est envoyé.)";
      msg.dataset.copy = "waitlist-success";
      form.reset();
    });
  }
})();
