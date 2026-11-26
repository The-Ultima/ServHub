const searchForm = document.getElementById("searchForm");
const searchInput = document.getElementById("serviceSearch");
const categoryFilters = document.getElementById("categoryFilters");
const serviceListings = document.getElementById("serviceListings");
const resultsCount = document.getElementById("resultsCount");
const emptyState = document.getElementById("emptyState");
const catalogStatus = document.getElementById("catalogStatus");
const bookingDialog = document.getElementById("bookingDialog");
const bookingForm = document.getElementById("bookingForm");
const bookingStatus = document.getElementById("bookingStatus");
const confirmBooking = document.getElementById("confirmBooking");
const bookingsSection = document.getElementById("bookingsSection");
const bookingList = document.getElementById("bookingList");
const noBookings = document.getElementById("noBookings");

let services = [];
let providers = [];
let currentUser = null;
let selectedCategory = "All providers";

function setMessage(element, message, success) {
  element.textContent = message;
  element.classList.toggle("success", Boolean(success));
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text) {
    element.textContent = text;
  }
  return element;
}

function getVisibleProviders() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  return providers.filter((provider) => {
    const categoryMatches = selectedCategory === "All providers" ||
      provider.service.name === selectedCategory;
    const searchMatches = !query ||
      `${provider.name} ${provider.service.name} ${provider.service.category} ${provider.address} ${provider.service.description}`
        .toLocaleLowerCase()
        .includes(query);
    return categoryMatches && searchMatches;
  });
}

function renderServices() {
  const visibleProviders = getVisibleProviders();
  serviceListings.replaceChildren();
  resultsCount.textContent = `${visibleProviders.length} ${visibleProviders.length === 1 ? "provider" : "providers"}`;
  emptyState.hidden = visibleProviders.length > 0;

  visibleProviders.forEach((provider) => {
    const card = makeElement("article", "service-card provider-card");
    const image = document.createElement("img");
    image.src = provider.service.image;
    image.alt = `${provider.service.name} service`;
    image.loading = "lazy";

    const content = makeElement("div", "service-card-content");
    content.append(makeElement("p", "service-category", provider.service.name));
    const providerHeading = makeElement("div", "provider-heading");
    if (provider.profileImage) {
      const avatar = document.createElement("img");
      avatar.className = "provider-avatar";
      avatar.src = provider.profileImage;
      avatar.alt = `${provider.name} profile`;
      avatar.loading = "lazy";
      providerHeading.append(avatar);
    }
    providerHeading.append(makeElement("h3", "", provider.name));
    content.append(providerHeading);
    content.append(makeElement("p", "service-description", provider.service.description));
    content.append(makeElement("p", "provider-detail", provider.address));
    content.append(makeElement(
      "p",
      "provider-experience",
      `${provider.experienceYears} ${provider.experienceYears === 1 ? "year" : "years"} of experience`
    ));

    const bookButton = makeElement(
      "button",
      "book-button",
      currentUser && currentUser.role === "provider" ? "Customer booking only" : "Request this provider"
    );
    bookButton.type = "button";
    bookButton.disabled = Boolean(currentUser && currentUser.role === "provider");
    bookButton.addEventListener("click", () => startBooking(provider.service, provider));
    content.append(bookButton);
    card.append(image, content);
    serviceListings.append(card);
  });
}

function renderCategories() {
  const categories = [
    "All providers",
    ...new Set(providers.map((provider) => provider.service.name))
  ];
  if (!categories.includes(selectedCategory)) {
    selectedCategory = "All providers";
  }
  categoryFilters.replaceChildren();

  categories.forEach((category) => {
    const button = makeElement("button", "category-button", category);
    button.type = "button";
    button.setAttribute("aria-pressed", String(selectedCategory === category));
    button.addEventListener("click", () => {
      selectedCategory = category;
      renderCategories();
      renderServices();
    });
    categoryFilters.append(button);
  });
}

function startBooking(service, provider = null) {
  if (!currentUser) {
    const next = new URLSearchParams({ book: service.id });
    if (provider) {
      next.set("provider", provider.id);
    }
    window.location.assign(`/login?next=${encodeURIComponent(`/services?${next}`)}`);
    return;
  }

  if (currentUser.role !== "customer") {
    setMessage(catalogStatus, "Only customer accounts can book a service.", false);
    return;
  }

  setMessage(catalogStatus, "", false);
  bookingForm.reset();
  document.getElementById("bookingServiceId").value = service.id;
  document.getElementById("bookingProviderId").value = provider ? provider.id : "";
  document.getElementById("bookingServiceName").textContent = provider
    ? `${service.name} with ${provider.name}`
    : service.name;
  document.getElementById("bookingDate").min = new Date().toISOString().slice(0, 10);
  setMessage(bookingStatus, "", false);
  bookingDialog.showModal();
  document.getElementById("bookingDate").focus();
}

function renderBookings(bookings) {
  bookingList.replaceChildren();
  noBookings.hidden = bookings.length > 0;

  bookings.forEach((booking) => {
    const item = makeElement("article", "booking-item");
    item.append(makeElement("h3", "", booking.serviceName));
    if (booking.providerName) {
      item.append(makeElement("p", "booking-provider", `Provider: ${booking.providerName}`));
    }
    item.append(makeElement(
      "p",
      "",
      `${new Date(`${booking.date}T12:00:00`).toLocaleDateString()} at ${booking.time}`
    ));
    item.append(makeElement("p", "", booking.address));
    item.append(makeElement("span", "booking-status", booking.status));
    bookingList.append(item);
  });
}

async function loadBookings() {
  if (!currentUser || currentUser.role !== "customer") {
    bookingsSection.hidden = true;
    return;
  }

  const response = await fetch("/api/bookings");
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Could not load your bookings.");
  }

  bookingsSection.hidden = false;
  renderBookings(result.bookings);
}

async function refreshProviders() {
  const response = await fetch("/api/providers");
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Could not refresh service providers.");
  }
  providers = result.providers;
  renderCategories();
  renderServices();
}

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  renderServices();
});

searchInput.addEventListener("input", renderServices);

document.getElementById("closeDialog").addEventListener("click", () => {
  bookingDialog.close();
});

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  confirmBooking.disabled = true;
  setMessage(bookingStatus, "", false);

  const formData = new FormData(bookingForm);
  const payload = {
    serviceId: formData.get("serviceId"),
    providerId: formData.get("providerId") || null,
    date: formData.get("date"),
    time: formData.get("time"),
    address: formData.get("address")
  };

  try {
    const response = await fetch("/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not submit the booking.");
    }

    const notificationMessage = result.notification && result.notification.sent
      ? " WhatsApp accepted the alert for the provider."
      : result.notification && result.notification.reason === "provider_not_opted_in"
        ? " This provider has not enabled WhatsApp booking alerts."
        : result.notification && result.notification.reason === "delivery_failed"
          ? " The WhatsApp alert could not be sent; please follow up with the provider separately."
          : "";
    setMessage(
      bookingStatus,
      `Booking request #${result.booking.id} submitted.${notificationMessage}`,
      !result.notification || result.notification.sent
    );
    try {
      await loadBookings();
    } catch {
      setMessage(catalogStatus, "Your booking was saved, but the booking list could not be refreshed.", false);
    }
    window.setTimeout(() => bookingDialog.close(), 900);
  } catch (error) {
    setMessage(
      bookingStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Please check that the server is running."
        : error.message,
      false
    );
  } finally {
    confirmBooking.disabled = false;
  }
});

async function initializeCatalog() {
  document.getElementById("currentYear").textContent = new Date().getFullYear();

  try {
    const [servicesResponse, providersResponse] = await Promise.all([
      fetch("/api/services"),
      fetch("/api/providers")
    ]);
    const [servicesResult, providersResult] = await Promise.all([
      servicesResponse.json(),
      providersResponse.json()
    ]);
    if (!servicesResponse.ok) {
      throw new Error(servicesResult.error || "Could not load services.");
    }
    if (!providersResponse.ok) {
      throw new Error(providersResult.error || "Could not load service providers.");
    }
    services = servicesResult.services;
    providers = providersResult.providers;
    const requestedCategory = new URLSearchParams(window.location.search).get("category");
    const requestedService = services.find((service) => service.id === requestedCategory);
    if (requestedService) {
      selectedCategory = requestedService.name;
    }
    renderCategories();
    renderServices();
  } catch (error) {
    resultsCount.textContent = "Providers unavailable";
    setMessage(
      catalogStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Please run the server and reopen this page."
        : error.message,
      false
    );
    return;
  }

  try {
    const response = await fetch("/api/auth/me");
    if (!response.ok) {
      throw new Error("Could not check your account.");
    }
    const result = await response.json();
    currentUser = result.user;
    renderServices();
    await loadBookings();

    if (currentUser && currentUser.role === "provider") {
      setMessage(catalogStatus, "You are listed as a provider. Bookings are available to customer accounts.", false);
    }

    const params = new URLSearchParams(window.location.search);
    const serviceToBook = services.find((service) => service.id === params.get("book"));
    const providerToBook = providers.find((provider) => String(provider.id) === params.get("provider"));
    if (serviceToBook && currentUser && currentUser.role === "customer") {
      startBooking(serviceToBook, providerToBook || null);
    }
  } catch (error) {
    setMessage(
      catalogStatus,
      "Could not check your sign-in. Please refresh the page or sign in again.",
      false
    );
  }

  window.setInterval(() => {
    if (document.visibilityState !== "visible") {
      return;
    }
    refreshProviders().catch((error) => {
      setMessage(catalogStatus, error.message || "Could not refresh service providers.", false);
    });
  }, 20000);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      refreshProviders().catch((error) => {
        setMessage(catalogStatus, error.message || "Could not refresh service providers.", false);
      });
    }
  });
}

initializeCatalog();
