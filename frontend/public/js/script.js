window.initWanderlustPage = function initWanderlustPage() {
  // Bootstrap form validation
  const forms = document.querySelectorAll(".needs-validation");
  Array.from(forms).forEach((form) => {
    if (form.dataset.validationBound === "1") return;
    form.dataset.validationBound = "1";
    form.addEventListener(
      "submit",
      (event) => {
        if (!form.checkValidity()) {
          event.preventDefault();
          event.stopPropagation();
        }
        form.classList.add("was-validated");
      },
      false
    );
  });

  // Tax switch functionality
  const taxSwitch = document.getElementById("switchCheckDefault");
  if (taxSwitch && taxSwitch.dataset.taxBound !== "1") {
    taxSwitch.dataset.taxBound = "1";
    taxSwitch.addEventListener("click", () => {
      const taxInfo = document.getElementsByClassName("tax-info");
      for (const info of taxInfo) {
        if (info.style.display !== "inline") {
          info.style.display = "inline";
        } else {
          info.style.display = "none";
        }
      }
    });
  }
  // Re-initialize Bootstrap carousels after in-place PJAX swaps
  if (typeof window.bootstrap !== "undefined" && window.bootstrap.Carousel) {
    document.querySelectorAll('[data-bs-ride="carousel"]').forEach((carouselEl) => {
      window.bootstrap.Carousel.getOrCreateInstance(carouselEl).cycle();
    });
  }
};

document.addEventListener("DOMContentLoaded", window.initWanderlustPage);
