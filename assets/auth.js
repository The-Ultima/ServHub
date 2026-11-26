const authForm = document.getElementById("authForm");
const authView = document.getElementById("authView");
const accountView = document.getElementById("accountView");
const nameField = document.getElementById("nameField");
const nameInput = document.getElementById("name");
const phoneInput = document.getElementById("phone");
const modeTabs = document.getElementById("modeTabs");
const providerFields = document.getElementById("providerFields");
const providerAddress = document.getElementById("providerAddress");
const providerService = document.getElementById("providerService");
const providerExperience = document.getElementById("providerExperience");
const providerWhatsappOptIn = document.getElementById("providerWhatsappOptIn");
const passwordInput = document.getElementById("password");
const loginTab = document.getElementById("loginTab");
const signupTab = document.getElementById("signupTab");
const authTitle = document.getElementById("authTitle");
const authDescription = document.getElementById("authDescription");
const submitButton = document.getElementById("submitButton");
const statusMessage = document.getElementById("statusMessage");
const accountStatus = document.getElementById("accountStatus");
const providerNotificationControls = document.getElementById("providerNotificationControls");
const providerNotificationsEnabled = document.getElementById("providerNotificationsEnabled");
const providerNotificationStatus = document.getElementById("providerNotificationStatus");
const settingsToggle = document.getElementById("settingsToggle");
const profileSettings = document.getElementById("profileSettings");
const profileSettingsForm = document.getElementById("profileSettingsForm");
const profileFields = document.getElementById("profileFields");
const profileName = document.getElementById("profileName");
const profilePhone = document.getElementById("profilePhone");
const profileEmail = document.getElementById("profileEmail");
const profileAddress = document.getElementById("profileAddress");
const providerProfileFields = document.getElementById("providerProfileFields");
const profileService = document.getElementById("profileService");
const profileExperience = document.getElementById("profileExperience");
const profileSaveButton = document.getElementById("saveProfileButton");
const profileStatus = document.getElementById("profileStatus");
const profilePhotoInput = document.getElementById("profilePhotoInput");
const profilePhotoPreview = document.getElementById("profilePhotoPreview");
const profilePhotoPlaceholder = document.getElementById("profilePhotoPlaceholder");
const uploadProfilePhoto = document.getElementById("uploadProfilePhoto");
const removeProfilePhoto = document.getElementById("removeProfilePhoto");
const profilePhotoStatus = document.getElementById("profilePhotoStatus");
const providerListingControls = document.getElementById("providerListingControls");
const providerListingDescription = document.getElementById("providerListingDescription");
const providerListingButton = document.getElementById("providerListingButton");
const providerListingStatus = document.getElementById("providerListingStatus");

let currentMode = new URLSearchParams(window.location.search).get("mode") === "signup"
  ? "signup"
  : "login";
let providerServicesReady = false;
let providerNotificationsOptIn = false;
let currentUser = null;
let profilePhotoPreviewUrl = null;

function getSafeReturnPath() {
  const requestedPath = new URLSearchParams(window.location.search).get("next");
  if (!requestedPath || !requestedPath.startsWith("/") || requestedPath.startsWith("//")) {
    return null;
  }

  const target = new URL(requestedPath, window.location.origin);
  return target.origin === window.location.origin
    ? `${target.pathname}${target.search}${target.hash}`
    : null;
}

function setStatus(element, message, isSuccess) {
  element.textContent = message;
  element.classList.toggle("success", Boolean(isSuccess));
}

function setProfilePhotoPreview(imageUrl) {
  if (profilePhotoPreviewUrl) {
    URL.revokeObjectURL(profilePhotoPreviewUrl);
    profilePhotoPreviewUrl = null;
  }
  profilePhotoPreview.hidden = !imageUrl;
  profilePhotoPlaceholder.hidden = Boolean(imageUrl);
  if (imageUrl) {
    profilePhotoPreview.src = imageUrl;
  } else {
    profilePhotoPreview.removeAttribute("src");
  }
  removeProfilePhoto.hidden = !currentUser || !currentUser.profileImage;
}

function populateProfileSettings(user) {
  currentUser = user;
  profileName.value = user.name || "";
  profilePhone.value = user.phone ? user.phone.replace(/^\+91/, "") : "";
  profileEmail.value = user.email || "";
  profileAddress.value = user.address || "";
  providerProfileFields.hidden = user.role !== "provider";
  profileAddress.required = user.role === "provider";
  profileService.required = user.role === "provider";
  profileExperience.required = user.role === "provider";
  profileService.value = user.serviceId || "";
  profileExperience.value = user.experienceYears ?? "";
  providerListingControls.hidden = user.role !== "provider";
  providerListingButton.textContent = user.isListed
    ? "Withdraw public service profile"
    : "Reactivate service profile";
  providerListingDescription.textContent = user.isListed
    ? "Your provider profile is visible in the services directory."
    : "Your profile is hidden from new customers. Your account and booking history are kept.";
  setProfilePhotoPreview(user.profileImage);
}

function setMode(mode) {
  modeTabs.hidden = false;
  authForm.hidden = false;
  currentMode = mode;
  const isSignup = mode === "signup";
  const isProviderSignup = isSignup &&
    authForm.querySelector('input[name="role"]:checked').value === "provider";

  loginTab.classList.toggle("is-active", !isSignup);
  signupTab.classList.toggle("is-active", isSignup);
  loginTab.setAttribute("aria-selected", String(!isSignup));
  signupTab.setAttribute("aria-selected", String(isSignup));
  nameField.hidden = !isSignup;
  nameInput.required = isSignup;
  providerFields.hidden = !isProviderSignup;
  providerAddress.required = isProviderSignup;
  providerService.required = isProviderSignup;
  providerExperience.required = isProviderSignup;
  passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
  authTitle.textContent = isSignup ? "Create your account" : "Welcome back";
  authDescription.textContent = isSignup
    ? "Choose your account type and create your ServHub account."
    : "Sign in to your ServHub account.";
  phoneInput.readOnly = false;
  document.getElementById("phoneHelp").textContent = isSignup
    ? "Use your 10-digit Indian mobile number."
    : "Use your 10-digit Indian mobile number.";
  setStatus(statusMessage, "", false);
}

function showAccount(user) {
  authView.hidden = true;
  accountView.hidden = false;
  profileSettings.hidden = true;
  settingsToggle.setAttribute("aria-expanded", "false");
  populateProfileSettings(user);
  providerNotificationsOptIn = Boolean(user.whatsappNotificationsOptIn);
  providerNotificationControls.hidden = user.role !== "provider";
  providerNotificationsEnabled.checked = providerNotificationsOptIn;
  setStatus(providerNotificationStatus, "", false);
  document.getElementById("welcomeMessage").textContent = `Welcome, ${user.name}`;
  document.getElementById("accountDescription").textContent = user.role === "provider"
    ? `Service provider account: ${user.serviceName || "service not set"} · ${user.experienceYears ?? 0} years of experience.`
    : "You are signed in with a customer account.";
}

async function loadProviderServices() {
  try {
    const response = await fetch("/api/services");
    const result = await response.json();
    if (!response.ok || !Array.isArray(result.services)) {
      throw new Error(result.error || "Could not load service categories.");
    }

    providerService.replaceChildren(new Option("Choose one", ""));
    profileService.replaceChildren(new Option("Choose one", ""));
    result.services.forEach((service) => {
      providerService.add(new Option(service.name, service.id));
      profileService.add(new Option(service.name, service.id));
    });
    profileService.disabled = false;
    profileService.value = currentUser && currentUser.role === "provider"
      ? currentUser.serviceId
      : "";
    providerServicesReady = true;
    providerService.disabled = false;
  } catch (error) {
    providerServicesReady = false;
    providerService.replaceChildren(new Option("Service categories unavailable", ""));
    providerService.disabled = true;
    profileService.replaceChildren(new Option("Service categories unavailable", ""));
    profileService.disabled = true;
    setStatus(
      statusMessage,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  }
}

loginTab.addEventListener("click", () => setMode("login"));
signupTab.addEventListener("click", () => setMode("signup"));
authForm.querySelectorAll('input[name="role"]').forEach((input) => {
  input.addEventListener("change", () => setMode(currentMode));
});

settingsToggle.addEventListener("click", () => {
  const isOpen = settingsToggle.getAttribute("aria-expanded") === "true";
  settingsToggle.setAttribute("aria-expanded", String(!isOpen));
  profileSettings.hidden = isOpen;
});

profileSettingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus(profileStatus, "", false);
  profileSaveButton.disabled = true;

  try {
    const response = await fetch("/api/profile/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: profileName.value,
        phone: `+91${profilePhone.value}`,
        email: profileEmail.value,
        address: profileAddress.value,
        serviceId: profileService.value,
        experienceYears: profileExperience.value
      })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not update your profile.");
    }

    populateProfileSettings(result.user);
    setStatus(profileStatus, "Your profile has been updated.", true);
  } catch (error) {
    setStatus(
      profileStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  } finally {
    profileSaveButton.disabled = false;
  }
});

providerNotificationsEnabled.addEventListener("change", async () => {
  const enabled = providerNotificationsEnabled.checked;
  providerNotificationsEnabled.disabled = true;
  setStatus(providerNotificationStatus, "", false);

  try {
    const response = await fetch("/api/providers/whatsapp-notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not update WhatsApp notifications.");
    }

    providerNotificationsOptIn = result.whatsappNotificationsOptIn;
    providerNotificationsEnabled.checked = providerNotificationsOptIn;
    setStatus(
      providerNotificationStatus,
      providerNotificationsOptIn
        ? "WhatsApp booking alerts are enabled."
        : "WhatsApp booking alerts are disabled.",
      true
    );
  } catch (error) {
    providerNotificationsEnabled.checked = providerNotificationsOptIn;
    setStatus(
      providerNotificationStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  } finally {
    providerNotificationsEnabled.disabled = false;
  }
});

providerListingButton.addEventListener("click", async () => {
  providerListingButton.disabled = true;
  setStatus(providerListingStatus, "", false);
  try {
    const response = await fetch("/api/providers/listing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !currentUser.isListed })
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not update your service profile visibility.");
    }
    populateProfileSettings(result.user);
    setStatus(
      providerListingStatus,
      result.user.isListed
        ? "Your provider profile is visible in the services directory."
        : "Your provider profile was withdrawn. Your account and booking history remain available.",
      true
    );
  } catch (error) {
    setStatus(
      providerListingStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  } finally {
    providerListingButton.disabled = false;
  }
});

profilePhotoInput.addEventListener("change", () => {
  const file = profilePhotoInput.files[0];
  if (!file) {
    uploadProfilePhoto.disabled = true;
    return;
  }
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
    profilePhotoInput.value = "";
    uploadProfilePhoto.disabled = true;
    setStatus(profilePhotoStatus, "Choose a JPG, PNG, or WebP image smaller than 2 MB.", false);
    return;
  }

  if (profilePhotoPreviewUrl) {
    URL.revokeObjectURL(profilePhotoPreviewUrl);
  }
  profilePhotoPreviewUrl = URL.createObjectURL(file);
  profilePhotoPreview.src = profilePhotoPreviewUrl;
  profilePhotoPreview.hidden = false;
  profilePhotoPlaceholder.hidden = true;
  uploadProfilePhoto.disabled = false;
  setStatus(profilePhotoStatus, "", false);
});

uploadProfilePhoto.addEventListener("click", async () => {
  const file = profilePhotoInput.files[0];
  if (!file) {
    return;
  }

  uploadProfilePhoto.disabled = true;
  setStatus(profilePhotoStatus, "", false);
  try {
    const response = await fetch("/api/profile/photo", {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not upload the profile picture.");
    }
    populateProfileSettings(result.user);
    profilePhotoInput.value = "";
    setStatus(profilePhotoStatus, "Profile picture updated.", true);
  } catch (error) {
    uploadProfilePhoto.disabled = false;
    setStatus(
      profilePhotoStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  }
});

removeProfilePhoto.addEventListener("click", async () => {
  removeProfilePhoto.disabled = true;
  setStatus(profilePhotoStatus, "", false);
  try {
    const response = await fetch("/api/profile/photo", { method: "DELETE" });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Could not remove the profile picture.");
    }
    populateProfileSettings(result.user);
    profilePhotoInput.value = "";
    uploadProfilePhoto.disabled = true;
    setStatus(profilePhotoStatus, "Profile picture removed.", true);
  } catch (error) {
    setStatus(
      profilePhotoStatus,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  } finally {
    removeProfilePhoto.disabled = false;
  }
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus(statusMessage, "", false);
  submitButton.disabled = true;

  const formData = new FormData(authForm);
  const payload = {
    name: formData.get("name"),
    phone: `+91${formData.get("phone")}`,
    password: formData.get("password"),
    role: formData.get("role"),
    address: formData.get("address"),
    serviceId: formData.get("serviceId"),
    experienceYears: formData.get("experienceYears"),
    whatsappNotificationsOptIn: providerWhatsappOptIn.checked
  };

  try {
    const response = await fetch(`/api/auth/${currentMode}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Unable to authenticate. Please try again.");
    }

    const returnPath = getSafeReturnPath();
    if (returnPath) {
      window.location.assign(returnPath);
      return;
    }

    showAccount(result.user);
  } catch (error) {
    setStatus(
      statusMessage,
      error instanceof TypeError
        ? "Could not connect to ServHub. Make sure the server is running."
        : error.message,
      false
    );
  } finally {
    submitButton.disabled = false;
  }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  const logoutButton = document.getElementById("logoutButton");
  logoutButton.disabled = true;
  setStatus(accountStatus, "", false);

  try {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    if (!response.ok) {
      throw new Error("Could not sign out. Please try again.");
    }

    accountView.hidden = true;
    authView.hidden = false;
    authForm.reset();
    profileSettingsForm.reset();
    profileSettings.hidden = true;
    settingsToggle.setAttribute("aria-expanded", "false");
    currentUser = null;
    setProfilePhotoPreview(null);
    profilePhotoInput.value = "";
    uploadProfilePhoto.disabled = true;
    setMode("login");
  } catch (error) {
    setStatus(accountStatus, error.message, false);
  } finally {
    logoutButton.disabled = false;
  }
});

async function restoreSession() {
  if (window.location.protocol === "file:") {
    return;
  }

  try {
    const response = await fetch("/api/auth/me");
    if (!response.ok) {
      throw new Error("Could not check your account.");
    }
    const result = await response.json();
    if (result.user) {
      const returnPath = getSafeReturnPath();
      if (returnPath) {
        window.location.assign(returnPath);
        return;
      }
      showAccount(result.user);
    }
  } catch (error) {
    setStatus(statusMessage, "Could not connect to ServHub. Make sure the server is running.", false);
  }
}

document.getElementById("currentYear").textContent = new Date().getFullYear();
setMode(currentMode);
loadProviderServices();
restoreSession();
