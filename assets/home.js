const slides = document.getElementById("serviceSlides");
const cards = Array.from(slides.querySelectorAll(".service-card"));
const previousButton = document.getElementById("previousSlide");
const nextButton = document.getElementById("nextSlide");

function goToSlide(index) {
  const nextIndex = (index + cards.length) % cards.length;
  slides.scrollTo({ left: nextIndex * slides.clientWidth, behavior: "smooth" });
}

function getActiveSlide() {
  return Math.round(slides.scrollLeft / slides.clientWidth);
}

previousButton.addEventListener("click", () => {
  goToSlide(getActiveSlide() - 1);
});

nextButton.addEventListener("click", () => {
  goToSlide(getActiveSlide() + 1);
});

window.setInterval(() => {
  if (slides.clientWidth) {
    goToSlide(getActiveSlide() + 1);
  }
}, 5000);
