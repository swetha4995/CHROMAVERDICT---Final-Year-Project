// Wiring finder: sensor modules pull their signal lines up to VCC.
// With the ESP32 internal pull-DOWN on, any pin reading HIGH has a powered
// module's signal wire on it. Prints every such pin.
const int pins[] = {0, 2, 4, 5, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33};

void setup() {
  Serial.begin(115200);
  for (int p : pins) pinMode(p, INPUT_PULLDOWN);
}

void loop() {
  Serial.print("HIGH pins: ");
  int n = 0;
  for (int p : pins) {
    if (digitalRead(p)) { Serial.printf("D%d ", p); n++; }
  }
  if (!n) Serial.print("none");
  Serial.println();
  delay(1000);
}
