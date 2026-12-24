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

  // Hide global loader once new page content is mounted
  if (typeof window.hideWanderlustLoader === "function") {
    window.hideWanderlustLoader();
  }
};

(function initGlobalPageLoader() {
  const loader = document.getElementById("wlPageLoader");
  const progress = document.getElementById("wlTopProgress");
  let delayTimer = null;
  let safetyTimer = null;

  window.showWanderlustLoader = function (immediate) {
    if (progress) {
      progress.classList.remove("is-done");
      progress.classList.add("is-active");
    }
    clearTimeout(delayTimer);
    clearTimeout(safetyTimer);
    if (loader) {
      if (immediate) {
        loader.hidden = false;
      } else {
        delayTimer = setTimeout(() => {
          loader.hidden = false;
        }, 200);
      }
    }
    // Safety auto-hide if navigation is cancelled
    safetyTimer = setTimeout(() => {
      window.hideWanderlustLoader();
    }, 20000);
  };

  window.hideWanderlustLoader = function () {
    clearTimeout(delayTimer);
    clearTimeout(safetyTimer);
    if (loader) loader.hidden = true;
    if (progress) {
      progress.classList.remove("is-active");
      progress.classList.add("is-done");
    }
  };

  // Show loader on normal page link clicks (skip hash, mailto/tel, new tab, PJAX tabs, JS-prevented clicks)
  document.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;

    const link = event.target.closest("a[href]");
    if (!link) return;
    if (link.closest("#mobileBottomNav")) return;
    if (link.target === "_blank" || link.hasAttribute("download")) return;

    const href = link.getAttribute("href") || "";
    if (!href || href.startsWith("#") || href.startsWith("tel:") || href.startsWith("mailto:") || href.startsWith("javascript:")) {
      return;
    }

    try {
      const dest = new URL(link.href, window.location.origin);
      if (dest.origin !== window.location.origin) return;
      if (dest.pathname === window.location.pathname && dest.search === window.location.search && dest.hash) {
        return;
      }
    } catch (e) {
      return;
    }

    window.showWanderlustLoader(false);
  });

  // Show loader on valid form submissions (Login, Sign Up, Booking, Add Hotel, Search, Reviews)
  document.addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    const form = event.target;
    if (form && typeof form.checkValidity === "function" && form.classList.contains("needs-validation") && !form.checkValidity()) {
      return;
    }
    window.showWanderlustLoader(false);
  });

  window.addEventListener("pageshow", window.hideWanderlustLoader);
  window.addEventListener("load", window.hideWanderlustLoader);
})();

document.addEventListener("DOMContentLoaded", window.initWanderlustPage);
