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

    var readyBox = $("wa-ready-box");
    var fallbackLink = $("wa-fallback-link");
    if (readyBox && fallbackLink) {
      fallbackLink.href = waUrl;
      readyBox.hidden = false;
    }

    var popup = window.open(waUrl, "_blank");
    if (popup) {
      popup.opener = null;
    } else {
      window.location.href = waUrl;
    }
  });

  // Reviews filter & dynamic review submission
  var activeReviewFilter = "all";

  function updateReviewCounts() {
    var cards = document.querySelectorAll("#reviews-grid .rev");
    var total = cards.length;
    var danus = 0;
    var tinggal = 0;

    cards.forEach(function (card) {
      var cat = card.getAttribute("data-cat");
      if (cat === "danus") danus += 1;
      if (cat === "tinggal") tinggal += 1;
    });

    if ($("review-total-count")) $("review-total-count").textContent = String(total);
    if ($("count-all")) $("count-all").textContent = String(total);
    if ($("count-danus")) $("count-danus").textContent = String(danus);
    if ($("count-tinggal")) $("count-tinggal").textContent = String(tinggal);
  }

  function applyReviewFilter(filter) {
    activeReviewFilter = filter;
    document.querySelectorAll(".filter-tab").forEach(function (btn) {
      var isMatch = btn.getAttribute("data-filter") === filter;
      btn.classList.toggle("is-active", isMatch);
      btn.setAttribute("aria-selected", String(isMatch));
    });

    document.querySelectorAll("#reviews-grid .rev").forEach(function (card) {
      var cat = card.getAttribute("data-cat");
      var visible = filter === "all" || cat === filter;
      card.classList.toggle("is-hidden", !visible);
      if (visible) {
        card.classList.add("in");
      }
    });
  }

  document.querySelectorAll(".filter-tab").forEach(function (btn) {
    btn.addEventListener("click", function () {
      applyReviewFilter(this.getAttribute("data-filter"));
    });
  });

  function createReviewElement(item) {
    var figure = document.createElement("figure");
    figure.className = "card rev rev-compact rv in";
    figure.setAttribute("data-cat", item.cat === "tinggal" ? "tinggal" : "danus");

    var top = document.createElement("div");
    top.className = "rev-top";

    var stars = document.createElement("div");
    stars.className = "stars";
    var count = Math.min(5, Math.max(1, Number(item.rating) || 5));
    stars.setAttribute("role", "img");
    stars.setAttribute("aria-label", count + " dari 5 bintang");
    stars.textContent = "★★★★★".slice(0, count) + "☆☆☆☆☆".slice(0, 5 - count);

    var tag = document.createElement("span");
    tag.className = "rev-tag";
    tag.textContent = item.cat === "tinggal" ? "Barang ketinggalan" : "Antar danusan";

    top.appendChild(stars);
    top.appendChild(tag);

    var quote = document.createElement("blockquote");
    quote.textContent = "“" + item.teks + "”";

    var caption = document.createElement("figcaption");
    caption.className = "who";

    var av = document.createElement("span");
    av.className = "av";
    av.setAttribute("aria-hidden", "true");
    av.textContent = item.nama.trim().charAt(0).toUpperCase() || "C";

    var meta = document.createElement("span");
    var b = document.createElement("b");
    b.textContent = item.nama;
    var small = document.createElement("small");
    small.textContent = item.peran || "Pelanggan CHATIP";
    meta.appendChild(b);
    meta.appendChild(small);

    caption.appendChild(av);
    caption.appendChild(meta);

    figure.appendChild(top);
    figure.appendChild(quote);
    figure.appendChild(caption);

    return figure;
  }

  function loadSavedReviews() {
    var grid = $("reviews-grid");
    if (!grid) return;
    try {
      var saved = JSON.parse(localStorage.getItem("chatip-reviews") || "[]");
      if (Array.isArray(saved)) {
        saved.forEach(function (item) {
          if (item && item.nama && item.teks) {
            grid.prepend(createReviewElement(item));
          }
        });
      }
    } catch (e) {}
    updateReviewCounts();
    applyReviewFilter(activeReviewFilter);
  }

  var reviewForm = $("review-form");
  if (reviewForm) {
    reviewForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var nama = $("rev-nama").value.trim();
      var peran = $("rev-peran").value.trim();
      var cat = $("rev-layanan").value;
      var rating = $("rev-rating").value;
      var teks = $("rev-teks").value.trim();

      if (!nama || !teks) {
        $("rev-err").textContent = "Mohon isi nama dan ulasan terlebih dahulu.";
        return;
      }

      $("rev-err").textContent = "";
      var newItem = {
        nama: nama,
        peran: peran || "Mahasiswa",
        cat: cat,
        rating: rating,
        teks: teks
      };

      var grid = $("reviews-grid");
      if (grid) {
        grid.prepend(createReviewElement(newItem));
      }

      try {
        var existing = JSON.parse(localStorage.getItem("chatip-reviews") || "[]");
        if (!Array.isArray(existing)) existing = [];
        existing.push(newItem);
        localStorage.setItem("chatip-reviews", JSON.stringify(existing));
      } catch (err) {}

      updateReviewCounts();
      applyReviewFilter("all");
      reviewForm.reset();
      $("rev-status").textContent = "Ulasan berhasil ditambahkan!";
      setTimeout(function () {
        $("rev-status").textContent = "";
      }, 4000);
    });
  }

  loadSavedReviews();

  // Lightbox for documentation photos
  var lightbox = $("photo-lightbox");
  var lightboxImg = $("lightbox-img");
  var lightboxCaption = $("lightbox-caption");
  var lightboxClose = $("lightbox-close");
  var lightboxBackdrop = $("lightbox-backdrop");

  function openLightbox(src, caption, altText) {
    if (!lightbox || !lightboxImg || !lightboxCaption) return;
    lightboxImg.src = src;
    lightboxImg.alt = altText || caption || "Foto dokumentasi pengantaran CHATIP";
    lightboxCaption.textContent = caption || "";
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    if (lightboxClose) lightboxClose.focus();
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
    if (lightboxImg) lightboxImg.src = "";
  }

  document.querySelectorAll(".doc-item, .rev-photo-btn").forEach(function (trigger) {
    trigger.addEventListener("click", function () {
      var img = this.querySelector("img");
      openLightbox(
        this.getAttribute("data-src"),
        this.getAttribute("data-caption"),
        img ? img.alt : ""
      );
    });
  });

  if (lightboxClose) lightboxClose.addEventListener("click", closeLightbox);
  if (lightboxBackdrop) lightboxBackdrop.addEventListener("click", closeLightbox);
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeLightbox();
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
