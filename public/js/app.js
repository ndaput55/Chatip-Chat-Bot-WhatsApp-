(function () {
  "use strict";

  // Nomor WhatsApp resmi CHATIP (format internasional tanpa tanda +)
  var WA_NUMBER = "6283139721860";

  var SERVICES = {
    danus: {
      nama: "Antar danusan",
      perKm: 2000,
      hint: "Rp 2.000 per km, bisa antar banyak pesanan dalam satu rute."
    },
    tinggal: {
      nama: "Barang ketinggalan",
      perKm: 2000,
      hint: "Rp 2.000 per km, kurir ambil dari kos dan antar ke kampus."
    }
  };

  function $(id) {
    return document.getElementById(id);
  }

  function formatRp(amount) {
    return "Rp " + Math.round(amount).toLocaleString("id-ID");
  }

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var shownPrice = null;
  var rafId = null;

  function tweenPrice(targetPrice) {
    var hargaEl = $("harga");
    if (!hargaEl) return;

    if (shownPrice === null || reduceMotion) {
      shownPrice = targetPrice;
      hargaEl.textContent = formatRp(targetPrice);
      return;
    }

    var startPrice = shownPrice;
    var startTime = performance.now();
    cancelAnimationFrame(rafId);

    function frame(now) {
      var progress = Math.min(1, (now - startTime) / 360);
      var eased = 1 - Math.pow(1 - progress, 3);
      shownPrice = startPrice + (targetPrice - startPrice) * eased;
      hargaEl.textContent = formatRp(shownPrice);
      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  var state = {
    layanan: "danus",
    jarak: 2
  };

  function clampDistance(value) {
    var num = parseInt(value, 10);
    if (isNaN(num) || num < 1) return 1;
    if (num > 30) return 30;
    return num;
  }

  function syncUI(source) {
    var svc = SERVICES[state.layanan] || SERVICES.danus;
    var estimasi = state.jarak * svc.perKm;

    // Update hero calculator
    var radio = document.querySelector('input[name="calc-layanan"][value="' + state.layanan + '"]');
    if (radio && source !== "calc-radio") {
      radio.checked = true;
    }

    var slider = $("jarak");
    if (slider) {
      var sliderVal = Math.min(15, Math.max(1, state.jarak));
      if (source !== "calc-range") {
        slider.value = sliderVal;
      }
      var pct = ((sliderVal - 1) / (15 - 1)) * 100;
      slider.style.setProperty("--p", pct + "%");
    }

    $("o-jarak").textContent = state.jarak + " km";
    $("ket").textContent = svc.nama + " • " + state.jarak + " km";
    $("hint").textContent = svc.hint;
    tweenPrice(estimasi);

    // Update order form fields & summary
    var fLayanan = $("f-layanan");
    if (fLayanan && source !== "form-select") {
      fLayanan.value = state.layanan;
    }

    var fJarak = $("f-jarak");
    if (fJarak && source !== "form-distance") {
      fJarak.value = state.jarak;
    }

    $("form-ket").textContent = svc.nama + " • " + state.jarak + " km";
    $("form-harga").textContent = formatRp(estimasi);
  }

  // Hero calculator listeners
  document.querySelectorAll('input[name="calc-layanan"]').forEach(function (radio) {
    radio.addEventListener("change", function () {
      state.layanan = this.value;
      syncUI("calc-radio");
    });
  });

  $("jarak").addEventListener("input", function () {
    state.jarak = clampDistance(this.value);
    syncUI("calc-range");
  });

  // Form listeners
  $("f-layanan").addEventListener("change", function () {
    state.layanan = this.value;
    syncUI("form-select");
  });

  $("f-jarak").addEventListener("input", function () {
    if (this.value === "") return;
    state.jarak = clampDistance(this.value);
    syncUI("form-distance");
  });

  $("f-jarak").addEventListener("blur", function () {
    state.jarak = clampDistance(this.value);
    syncUI("form-distance-blur");
  });

  // Lanjut ke form sambil fokus ke input nama
  $("lanjut-pesan").addEventListener("click", function () {
    setTimeout(function () {
      var namaEl = $("nama");
      if (namaEl) namaEl.focus({ preventScroll: true });
    }, 350);
  });

  function validateForm() {
    var requiredFields = [
      { id: "nama", label: "Nama pemesan" },
      { id: "jemput", label: "Titik ambil" },
      { id: "antar", label: "Tujuan antar" },
      { id: "isi", label: "Isi paket" }
    ];

    var firstInvalid = null;
    var missingLabels = [];

    requiredFields.forEach(function (item) {
      var el = $(item.id);
      var val = el.value.trim();
      if (!val) {
        el.classList.add("is-invalid");
        missingLabels.push(item.label);
        if (!firstInvalid) firstInvalid = el;
      } else {
        el.classList.remove("is-invalid");
      }
    });

    if (firstInvalid) {
      $("err").textContent = "Mohon lengkapi: " + missingLabels.join(", ") + ".";
      firstInvalid.focus();
      return false;
    }

    $("err").textContent = "";
    return true;
  }

  ["nama", "jemput", "antar", "isi"].forEach(function (id) {
    $(id).addEventListener("input", function () {
      if (this.value.trim()) {
        this.classList.remove("is-invalid");
      }
    });
  });

  function buildWhatsAppMessage() {
    var svc = SERVICES[state.layanan] || SERVICES.danus;
    var estimasi = state.jarak * svc.perKm;

    var lines = [
      "Halo CHATIP, saya mau pesan jasa antar.",
      "",
      "Nama: " + $("nama").value.trim(),
      "Layanan: " + svc.nama,
      "Perkiraan jarak: " + state.jarak + " km",
      "Perkiraan ongkir: " + formatRp(estimasi),
      "Isi paket: " + $("isi").value.trim(),
      "Ambil di: " + $("jemput").value.trim(),
      "Antar ke: " + $("antar").value.trim(),
      "Jam antar: " + $("slot").value
    ];

    var nowa = $("nowa").value.trim();
    if (nowa) {
      lines.push("No. WA pemesan: " + nowa);
    }

    var catatan = $("catatan").value.trim();
    if (catatan) {
      lines.push("Catatan: " + catatan);
    }

    return lines.join("\n");
  }

  $("order-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!validateForm()) return;

    var message = buildWhatsAppMessage();
    var waUrl = "https://wa.me/" + WA_NUMBER + "?text=" + encodeURIComponent(message);
    var popup = window.open(waUrl, "_blank");
    if (popup) {
      popup.opener = null;
    } else {
      window.location.href = waUrl;
    }
  });

  $("salin-pesan").addEventListener("click", function () {
    if (!validateForm()) return;

    var message = buildWhatsAppMessage();
    var statusEl = $("copy-status");

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(message).then(function () {
        statusEl.textContent = "Format pesanan disalin! Tinggal tempel di WA.";
        setTimeout(function () {
          statusEl.textContent = "";
        }, 4000);
      }).catch(function () {
        statusEl.textContent = "Gagal menyalin otomatis. Gunakan tombol Kirim ke WhatsApp.";
      });
    } else {
      statusEl.textContent = "Browser tidak mendukung salin otomatis.";
    }
  });

  // Theme toggle
  var themeToggle = $("theme-toggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      var root = document.documentElement;
      var current = root.getAttribute("data-theme");
      var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      var next;

      if (current === "dark") {
        next = "light";
      } else if (current === "light") {
        next = "dark";
      } else {
        next = prefersDark ? "light" : "dark";
      }

      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("chatip-theme", next);
      } catch (e) {}
    });
  }

  // Mobile navigation menu
  var menuToggle = $("menu-toggle");
  var mobileMenu = $("mobile-menu");
  if (menuToggle && mobileMenu) {
    menuToggle.addEventListener("click", function () {
      var isOpen = !mobileMenu.hidden;
      mobileMenu.hidden = isOpen;
      menuToggle.setAttribute("aria-expanded", String(!isOpen));
    });

    mobileMenu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        mobileMenu.hidden = true;
        menuToggle.setAttribute("aria-expanded", "false");
      });
    });
  }

  // Scroll reveal animation
  var revealEls = document.querySelectorAll(".rv");
  if ("IntersectionObserver" in window && !reduceMotion) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14 }
    );
    revealEls.forEach(function (el) {
      io.observe(el);
    });
  } else {
    revealEls.forEach(function (el) {
      el.classList.add("in");
    });
  }

  if (reduceMotion) {
    var scene = document.querySelector(".scene");
    if (scene && scene.pauseAnimations) {
      scene.pauseAnimations();
    }
  }

  syncUI("init");
})();
