// The scenes of the gallery page: one or two of every kind, across school subjects, each in 3 to 6 steps. The tests draw the
// same ones and measure them (tests/frame/scenes.test.ts), and scripts/stand-in-model.ts answers with them.
// COPY: every title, lead, name and line here is read by people.

export interface SceneExample {
  id: string;
  subject: string;
  lang?: string;
  title: string;
  lead: string;
  caption?: string;
  takeaway?: string;
  scene: Record<string, unknown> & { draw: string };
}

export const SCENES: SceneExample[] = [
  {
    id: "light-water", subject: "Physics", title: "Why a straw looks bent in a glass",
    lead: "Light goes slower in water than in air, so it changes direction where the two meet.",
    scene: {
      draw: "light", title: "A ray of light goes from air into water",
      body: { shape: "pool", n: 1.33, name: "Water" }, around: { name: "Air" }, normal: "normal",
      rays: [{ id: "ray", angle: 55, in: "Incoming ray", inside: "Refracted ray" }],
      steps: [
        { name: "Straight down", line: "A ray that hits the water at {ray.in} doesn't bend at all.", set: { ray: { angle: 0 } } },
        { name: "At a slant", line: "At {ray.in} from the normal it bends toward it, and goes on at {ray.inside}.", set: { ray: { angle: 35 } } },
        { name: "Almost flat", line: "Even at {ray.in} it still gets in, and now it bends by more: down to {ray.inside}.", set: { ray: { angle: 75 } } },
      ],
    },
    takeaway: "Going into something slower, light bends toward the normal.",
  },
  {
    id: "total-reflection", subject: "Physics", title: "When water turns into a mirror",
    lead: "A diver shines a lamp up at the surface and tips it further and further over.",
    scene: {
      draw: "light", title: "A lamp under water shines at the surface at three angles",
      body: { shape: "pool", n: 1.33, name: "Water" }, around: { name: "Air" }, normal: "normal",
      rays: [{ id: "lamp", from: "body", angle: 30, in: "From the lamp", out: "Into the air", reflected: "Reflected" }],
      steps: [
        { name: "Steep", line: "At {lamp.in} most of the light gets out, and it bends away from the normal to {lamp.out}.", on: ["lamp"], set: { lamp: { angle: 30 } } },
        { name: "Just before the limit", line: "At {lamp.in} it leaves at {lamp.out}, so it nearly runs along the water.", set: { lamp: { angle: 47 } } },
        { name: "Past the limit", line: "Above {lamp.critical} nothing gets out. All of the light goes back down.", set: { lamp: { angle: 60 } } },
      ],
    },
  },
  {
    id: "mirror", subject: "Physik", lang: "de", title: "Wie ein Spiegel Licht zurückwirft",
    lead: "Man misst beide Winkel vom Lot aus, also von der Senkrechten auf dem Spiegel.",
    scene: {
      draw: "light", title: "Ein Lichtstrahl trifft auf einen Spiegel",
      body: { shape: "mirror", name: "Spiegel" }, normal: "Lot",
      rays: [{ id: "strahl", angle: 40, in: "Einfallender Strahl", reflected: "Reflektierter Strahl" }],
      steps: [
        { name: "Flach", line: "Kommt der Strahl mit {strahl.in} an, geht er auf der anderen Seite mit {strahl.reflected} weg.", set: { strahl: { angle: 65 } } },
        { name: "Steil", line: "Bei {strahl.in} sind es wieder {strahl.reflected}.", set: { strahl: { angle: 20 } } },
        { name: "Genau von oben", line: "Bei 0° läuft er auf demselben Weg zurück.", set: { strahl: { angle: 0 } } },
      ],
    },
    takeaway: "Einfallswinkel und Reflexionswinkel sind immer gleich groß.",
  },
  {
    id: "prism", subject: "Physics", title: "How a prism makes a rainbow",
    lead: "White light is a mix of colours, and glass bends each of them by a slightly different amount.",
    scene: {
      draw: "light", title: "White light goes through a glass prism and comes out as colours",
      body: { shape: "prism", n: 1.52, name: "Glass prism" },
      rays: [{ id: "sun", colour: "white", angle: 48, in: "White light", inside: "The colours part", out: "Red to violet" }],
      spread: { times: 5, note: "Drawn five times as wide as it really is" },
      steps: [
        { name: "White light arrives", line: "All the colours still travel together.", on: ["sun.in"] },
        { name: "The first side", line: "Violet slows down the most in glass, so it bends the most.", on: ["sun.inside"] },
        { name: "The second side", line: "Every colour bends again in the same direction, and the gap between them grows.", on: ["sun.out"] },
      ],
    },
  },
  {
    id: "raindrop", subject: "Physics", title: "Where a rainbow stands in the sky",
    lead: "Sunlight goes into a drop, bounces off the back and comes out toward you.",
    scene: {
      draw: "light", title: "Sunlight goes through a raindrop and turns back",
      body: { shape: "drop", n: 1.333, name: "Raindrop" }, turn: true,
      rays: [{ id: "sun", height: 0.86, colour: "red", in: "Sunlight", inside: "Bent on the way in", back: "Bounced off the back", out: "To your eye" }],
      steps: [
        { name: "Near the middle", line: "A ray close to the middle comes back at only {sun.turn}.", set: { sun: { height: 0.3 } } },
        { name: "Near the edge", line: "At this height the angle is {sun.turn}, and it doesn't get any larger.", set: { sun: { height: 0.86 } } },
        { name: "At the very edge", line: "Further out it gets smaller again, down to {sun.turn}. So most of the light comes back near 42°, and that's where you see the bow.", set: { sun: { height: 0.98 } } },
      ],
    },
  },
  {
    id: "lens", subject: "Physics", title: "What a magnifying glass does to an image",
    lead: "The same lens gives a small image, a large one or an upright one. It depends on where the candle stands.",
    scene: {
      draw: "lens", title: "A candle in front of a lens, and its image", f: 10, unit: "cm", name: "Lens",
      object: { at: 30, height: 4, name: "Candle" }, image: { name: "Image" }, rays: {},
      steps: [
        { name: "Far away", line: "At {object.at} the image stands on its head and is {image.times} times as tall.", set: { object: { at: 30 } } },
        { name: "Twice the focal length", line: "At {object.at} the image is as tall as the candle.", set: { object: { at: 20 } } },
        { name: "Closer", line: "At {object.at} it grows to {image.times} times the height, {image.at} behind the lens.", set: { object: { at: 14 } } },
        { name: "Inside the focus", line: "At {object.at} the rays no longer meet. Your eye follows them back and sees a large, upright candle.", set: { object: { at: 6 }, image: { name: "What you see" } } },
      ],
    },
  },
  {
    id: "moon", subject: "Astronomy", title: "Why the moon has phases",
    lead: "The sun always lights half of the moon. How much of that half we see depends on where the moon is.",
    caption: "Seen from above the North Pole. Sizes and distances are not to scale.",
    scene: {
      draw: "orbit", title: "The moon goes round the earth while the sun shines from the right", light: "right",
      sun: { name: "Sunlight" }, centre: { name: "Earth" }, body: { name: "Moon", at: "waxing crescent" }, seen: "Seen from Earth",
      steps: [
        { name: "New moon", line: "The moon stands between us and the sun, so its bright side faces away from us.", set: { body: { at: "new" } } },
        { name: "First quarter", line: "A week later we see half of the bright side: {body.lit} of the disc.", set: { body: { at: "first quarter" } } },
        { name: "Full moon", line: "Now the earth is between them, and we look straight at the bright side.", set: { body: { at: "full" } } },
        { name: "Last quarter", line: "After three weeks it's half again, and this time the left half.", set: { body: { at: "last quarter" } } },
      ],
    },
  },
  {
    id: "seasons", subject: "Geography", title: "Why it's summer in June",
    lead: "The earth's axis is tilted, and it points the same way all year.",
    caption: "Seen from above. The orange dot is the North Pole. Sizes and distances are not to scale.",
    scene: {
      draw: "orbit", title: "The earth goes round the sun with its axis tilted",
      centre: { name: "Sun", shines: true }, body: { name: "Earth", at: "june", tilt: 23.4 },
      marks: [{ at: "june", name: "June" }, { at: "september", name: "September" }, { at: "december", name: "December" }, { at: "march", name: "March" }],
      steps: [
        { name: "June", line: "The North Pole leans toward the sun, so the north gets long days. At noon the sun is straight overhead at {body.overhead}.", set: { body: { at: "june" } } },
        { name: "September", line: "The axis leans neither toward the sun nor away from it. Day and night are the same length.", set: { body: { at: "september" } } },
        { name: "December", line: "Half a year later the North Pole leans away. The sun is overhead at {body.overhead}, and it's summer in the south.", set: { body: { at: "december" } } },
      ],
    },
  },
  {
    id: "slope", subject: "Physics", title: "Why a box stays put on a ramp",
    lead: "Its weight pulls it down the ramp, and friction holds against that.",
    scene: {
      draw: "forces", title: "A box rests on a ramp", unit: "N", surface: { slope: 25, name: "Ramp" }, block: { name: "Box", mass: 5 },
      forces: [{ id: "weight", is: "weight", name: "Weight" }, { id: "normal", is: "normal", name: "Normal force", hidden: true }, { id: "friction", is: "friction", name: "Friction", hidden: true }],
      split: { of: "weight", along: "Down the ramp", into: "Into the ramp", hidden: true }, still: true,
      steps: [
        { name: "Its weight", line: "The earth pulls on the box with {weight.size}, straight down." },
        { name: "Split in two", line: "{weight.along} of it pull along the ramp, and {weight.into} press into it.", set: { split: { hidden: false } } },
        { name: "The ramp holds against it", line: "The normal force takes up the pressing, and friction of {friction.size} stops the sliding.", set: { split: { hidden: true }, normal: { hidden: false }, friction: { hidden: false } } },
        { name: "Steeper", line: "At 35° friction has to hold {friction.size}. If it can't, the box starts to slide.", set: { surface: { slope: 35 } } },
      ],
    },
  },
  {
    id: "pushing", subject: "Physics", title: "What it takes to push a crate",
    lead: "You push a crate of 20 kg across a wooden floor.",
    scene: {
      draw: "forces", title: "A crate is pushed to the right across a floor", unit: "N", surface: { slope: 0, name: "Floor" }, block: { name: "Crate", mass: 20 }, still: false, g: 9.8,
      forces: [{ id: "weight", is: "weight", name: "Weight" }, { id: "normal", is: "normal", name: "Normal force" }, { id: "friction", is: "friction", mu: 0.3, toward: "left", name: "Friction" }, { id: "push", toward: "right", size: 120, name: "Your push" }],
      net: { name: "Left over" },
      steps: [
        { name: "Down and up", line: "The floor holds the crate up with {normal.size}, exactly its weight.", on: ["weight", "normal"] },
        { name: "Friction", line: "The rough floor pulls back with {friction.size}.", on: ["friction"] },
        { name: "What is left", line: "Of your 120 N, {net.size} are left over. They make the crate faster by {net.speedsUp}.", on: ["push", "friction", "net"] },
      ],
    },
  },
  {
    id: "pulley", subject: "Physics", title: "Lifting more than you can carry",
    lead: "You want to lift a sack of cement by 1 m. Each extra rope takes on part of its weight.",
    scene: {
      draw: "pulley", title: "A sack hangs from a pulley block", ropes: 2, unit: "N", lengthUnit: "m", lift: 0,
      load: { size: 240, name: "Sack" }, pull: { name: "Your pull" },
      steps: [
        { name: "One rope", line: "A single wheel only turns the direction round. You still pull with {pull.size}.", set: { ropes: 1, lift: 1 } },
        { name: "Two ropes", line: "Two ropes share the sack, so {pull.size} are enough. But you pull in {pull.way} of rope.", set: { ropes: 2 } },
        { name: "Four ropes", line: "Now it takes only {pull.size}, and {pull.way} of rope.", set: { ropes: 4 } },
      ],
    },
    takeaway: "Half the force always costs you twice the rope.",
  },
  {
    id: "throw", subject: "Physics", title: "The path of a thrown ball",
    lead: "You throw a ball at 15 m/s. Sideways nothing slows it down, and gravity only pulls it downward.",
    caption: "Without air. The dots are the same time apart.",
    scene: {
      draw: "path", title: "A ball flies in an arc and lands", speed: 15, angle: 50, time: 0.6, unit: "m",
      velocity: { name: "Speed", across: "sideways", up: "up or down" }, top: "Highest point", lands: "Lands",
      steps: [
        { name: "Going up", line: "It leaves your hand with {velocity.up} upward, and gravity takes away 9.8 m/s every second.", set: { time: 0.3 } },
        { name: "At the top", line: "After {top.time} it's {top.high} up. For a moment it only moves sideways.", set: { time: 1.1725 } },
        { name: "Coming down", line: "It falls as it rose, only backwards. After {lands.time} it lands {lands.range} away.", set: { time: 2.1 } },
      ],
    },
  },
  {
    id: "tangent", subject: "Mathematics", title: "From a slope between two points to a slope at one",
    lead: "The curve is $y = x^2/4$. How steep is it at $x = 2$?",
    scene: {
      draw: "plot", title: "A line through two points of a curve turns into the tangent", x: { from: 0, to: 6, name: "$x$" }, y: { from: 0, to: 9, name: "$y$" },
      curves: [{ id: "f", y: "x^2/4", name: "$x^2/4$" }],
      points: [{ id: "P", on: "f", x: 2, name: "$P$" }, { id: "Q", on: "f", x: 5, name: "$Q$" }],
      lines: [{ id: "secant", through: ["P", "Q"], name: "slope {secant.slope}", rise: {} }],
      steps: [
        { name: "Two points", line: "From $P$ to $Q$ the line goes up {secant.slope} for every step to the right." },
        { name: "Closer", line: "Move $Q$ to $x = 3$, and the slope drops to {secant.slope}.", set: { Q: { x: 3 } } },
        { name: "Almost there", line: "At $x = 2.2$ it's {secant.slope}. You can guess where this is going.", set: { Q: { x: 2.2 } } },
        { name: "The tangent", line: "When $Q$ reaches $P$, the line touches the curve in one point. Its slope is exactly {secant.slope}.", set: { Q: { hidden: true }, secant: { tangent: "f", x: 2, rise: false } } },
      ],
    },
  },
  {
    id: "area-under", subject: "Mathematics", title: "Measuring an area with a curved edge",
    lead: "You can't measure under a curve with a ruler, but you can fill it with rectangles.",
    scene: {
      draw: "plot", title: "Rectangles fill the area under a curve", x: { from: 0, to: 4 }, y: { from: 0, to: 10 },
      curves: [{ id: "f", y: "9 - x^2/2", name: "$9 - x^2/2$" }], areas: [{ id: "A", under: "f", from: 0, to: 4, blocks: 4 }],
      steps: [
        { name: "4 rectangles", line: "Together they are {A.sum}. The corners stick out over the curve, so that's too much." },
        { name: "10 rectangles", line: "Now it's {A.sum}. The corners are smaller.", set: { A: { blocks: 10 } } },
        { name: "40 rectangles", line: "With {A.sum} we're only {A.off} away.", set: { A: { blocks: 40 } } },
        { name: "The integral", line: "With thinner and thinner rectangles the sum settles at {A.value}. That's the integral.", set: { A: { blocks: 0, name: "{A.value}" } } },
      ],
    },
  },
  {
    id: "market", subject: "Economics", title: "What a cold summer does to ice cream prices",
    lead: "People want more when it's cheap, and sellers offer more when it's expensive. The price settles where both agree.",
    scene: {
      draw: "plot", title: "Demand and supply cross at the market price", x: { from: 0, to: 100, name: "Scoops a day" }, y: { from: 0, to: 5, name: "Price in €" }, let: { d: 4.7 },
      curves: [{ id: "demand", y: "d - 0.04x", name: "Demand" }, { id: "supply", y: "0.5 + 0.03x", name: "Supply" }],
      points: [{ id: "price", cross: ["demand", "supply"], guides: true, name: "{price.y} €" }],
      steps: [
        { name: "A normal summer", line: "The lines cross at {price.y} €, and {price.x} scoops are sold." },
        { name: "It turns cold", line: "At every price people now want fewer scoops, so the demand line moves to the left.", on: ["demand"], set: { let: { d: 3.3 } } },
        { name: "The new price", line: "They meet at {price.y} € and {price.x} scoops. Sellers earn less, and they sell less as well.", on: ["price"] },
      ],
    },
  },
  {
    id: "pythagoras", subject: "Mathematics", title: "Three squares on a right triangle",
    lead: "Put a square on each side of a triangle with a right angle, and compare their areas.",
    scene: {
      draw: "geometry", title: "A right triangle with a square on each side", unit: "cm", triangle: { AC: 3, BC: 4, C: 90 },
      angles: ["ACB"], squares: [{ id: "a", on: "AC" }, { id: "b", on: "BC" }, { id: "c", on: "AB" }],
      steps: [
        { name: "The two short sides", line: "Their squares have {a.area} and {b.area}.", on: ["a", "b"] },
        { name: "The long side", line: "Its square has {c.area}, which is exactly the two others together.", on: ["c"] },
        { name: "Other sides, same result", line: "With sides of 2 cm and 5 cm it's {a.area} and {b.area}, and the large one has {c.area}.", set: { triangle: { AC: 2, BC: 5 } } },
      ],
    },
  },
  {
    id: "inscribed", subject: "数学", lang: "zh", title: "圆周角为什么总是圆心角的一半",
    lead: "点 $C$ 在圆上走，看看它那里的角会不会变。",
    scene: {
      draw: "geometry", title: "圆上的一条弧，圆心角和圆周角",
      circle: { centre: "O", r: 5, points: { A: 215, B: 325, C: 100 } }, lines: ["OA", "OB", "CA", "CB"],
      angles: [{ id: "middle", at: "AOB" }, { id: "edge", at: "ACB" }],
      steps: [
        { name: "圆心角", line: "从圆心看弧 $AB$，角度是 {middle.angle}。", on: ["middle", "OA", "OB"] },
        { name: "圆周角", line: "从圆上的 $C$ 看同一段弧，只有 {edge.angle}，正好一半。", on: ["edge", "CA", "CB"] },
        { name: "把 $C$ 挪到右边", line: "$C$ 换了地方，可它那里还是 {edge.angle}。", set: { circle: { points: { C: 40 } } } },
        { name: "再挪到左边", line: "走到哪里都一样，因为它看的始终是同一段弧。", set: { circle: { points: { C: 150 } } } },
      ],
    },
  },
  {
    id: "water", subject: "Chemistry", title: "Why water sticks to itself",
    lead: "A water molecule isn't straight, and that gives it a positive and a negative side.",
    scene: {
      draw: "molecule", title: "A water molecule with its bond angle and charges", of: "H2O", name: "Water",
      angle: { hidden: true }, pairs: { name: "Free pairs", hidden: true }, charges: { hidden: true },
      steps: [
        { name: "Three atoms", line: "One oxygen atom holds two hydrogen atoms." },
        { name: "Free pairs", line: "The oxygen has two more pairs of electrons that don't bond with anything.", set: { pairs: { hidden: false } } },
        { name: "A bent shape", line: "They push the hydrogen atoms together, to an angle of {molecule.angle}.", set: { angle: { hidden: false } } },
        { name: "Two sides", line: "Oxygen pulls the electrons toward itself. So it's slightly negative, and the hydrogen side is slightly positive.", set: { charges: { hidden: false } } },
      ],
    },
  },
  {
    id: "burning", subject: "Chemistry", title: "What happens when natural gas burns",
    lead: "No atom disappears in a flame. They only find new partners.",
    scene: {
      draw: "reaction", title: "Methane and oxygen turn into carbon dioxide and water",
      from: [{ of: "CH4", name: "Methane" }, { n: 2, of: "O2", name: "Oxygen" }], to: [{ of: "CO2", name: "Carbon dioxide" }, { n: 2, of: "H2O", name: "Water" }],
      steps: [
        { name: "What goes in", line: "One methane molecule meets two oxygen molecules.", on: ["CH4", "O2"] },
        { name: "The carbon", line: "The carbon atom leaves with two of the oxygen atoms.", on: ["CO2"] },
        { name: "The hydrogen", line: "The {H.count} hydrogen atoms take the other two, and that makes two water molecules.", on: ["H2O"] },
      ],
    },
  },
  {
    id: "sodium", subject: "Chemistry", title: "Why sodium gives an electron away",
    lead: "Atoms are at their calmest with a full outer shell.",
    caption: "The shell model. Real electrons don't run in circles.",
    scene: {
      draw: "atom", title: "A sodium atom and its electron shells", of: "Na", name: "Sodium", ion: 0, nucleus: "Nucleus", outer: "Outer shell",
      steps: [
        { name: "The nucleus", line: "{atom.protons} protons and {atom.neutrons} neutrons sit in the middle.", on: ["nucleus"] },
        { name: "One electron alone", line: "Of its {atom.electrons} electrons, {atom.outer} is alone in the outer shell.", on: ["outer"] },
        { name: "It lets go", line: "Without that one, the shell below is the outer one, and it's full with {atom.outer}. The atom now has a charge of {atom.charge}.", set: { ion: 1 } },
      ],
    },
  },
  {
    id: "lamps", subject: "Physics", title: "Two lamps at one battery",
    lead: "Does the first lamp get darker when you add a second one? That depends on how you connect it.",
    scene: {
      draw: "circuit", title: "Lamps beside each other and one after the other", battery: { volts: 6, name: "Battery" },
      loop: [{ beside: [[{ id: "a", is: "lamp", ohms: 12, name: "Lamp A" }], [{ id: "s", is: "switch", name: "Switch", closed: false }, { id: "b", is: "lamp", ohms: 12, name: "Lamp B" }]] }],
      steps: [
        { name: "Only lamp A", line: "The switch is open. Lamp A gets {a.volts}, and {a.amps} flow through it." },
        { name: "Lamp B joins", line: "Each lamp has its own way to the battery, so A stays as bright as it was. The battery now gives {battery.amps}.", set: { s: { closed: true } } },
        { name: "One after the other", line: "In one line they share the 6 V. Each gets {a.volts}, and both are darker.", set: { loop: [{ id: "a", is: "lamp", ohms: 12, name: "Lamp A" }, { id: "b", is: "lamp", ohms: 12, name: "Lamp B" }] } },
      ],
    },
  },
  {
    id: "earth", subject: "Geography", title: "A cut through the earth",
    lead: "The ground we stand on is a thin skin on a very deep ball.",
    scene: {
      draw: "layers", title: "The earth cut open, with its layers to scale", shape: "ball", unit: "km",
      layers: [{ id: "inner", name: "Inner core", size: 1220 }, { id: "outer", name: "Outer core", size: 2260 }, { id: "mantle", name: "Mantle", size: 2860 }, { id: "crust", name: "Crust", size: 30 }],
      steps: [
        { name: "The crust", line: "It's about {crust.size} thick. That's less than half a percent of the way down.", on: ["crust"] },
        { name: "The mantle", line: "This rock is hot and solid, and it still creeps a few centimetres a year.", on: ["mantle"] },
        { name: "The outer core", line: "Liquid iron. Its currents make the earth's magnetic field.", on: ["outer"] },
        { name: "The inner core", line: "It's as hot as the surface of the sun, and the pressure keeps it solid.", on: ["inner"] },
      ],
    },
  },
  {
    id: "air", subject: "Erdkunde", lang: "de", title: "Wie hoch reicht die Luft?",
    lead: "Die Atmosphäre hat Schichten. Unser Wetter spielt sich nur in der untersten ab.",
    scene: {
      draw: "layers", title: "Die unteren Schichten der Atmosphäre im richtigen Maßstab", shape: "stack", unit: "km", zero: "bottom",
      layers: [{ id: "meso", name: "Mesosphäre", size: 35 }, { id: "strato", name: "Stratosphäre", size: 38 }, { id: "tropo", name: "Troposphäre", size: 12 }],
      marks: [{ id: "everest", at: 8.8, name: "Mount Everest, 8,8 km" }, { id: "ozone", at: 23, name: "Ozonschicht" }],
      steps: [
        { name: "Troposphäre", line: "Sie reicht bis etwa {tropo.to}. Hier gibt es Wolken, Regen und Wind.", on: ["tropo", "everest"] },
        { name: "Stratosphäre", line: "Zwischen {strato.from} und {strato.to} liegt die Ozonschicht, die uns vor UV-Licht schützt.", on: ["strato", "ozone"] },
        { name: "Mesosphäre", line: "Hier oben verglühen die meisten Sternschnuppen.", on: ["meso"] },
      ],
    },
  },
  {
    id: "cell", subject: "Biology", title: "What is inside an animal cell",
    lead: "A cell is like a small town, and each part has a job.",
    caption: "Simplified. The parts are not to scale.",
    scene: {
      draw: "inside", title: "An animal cell and its parts", body: { name: "Animal cell", wall: "Cell membrane" },
      parts: [
        { id: "nucleus", name: "Nucleus", shape: "round", size: "large", where: "middle" }, { id: "nucleolus", name: "Nucleolus", shape: "round", size: "small", in: "nucleus" },
        { id: "mito", name: "Mitochondria", shape: "bean", size: "small", many: 3 }, { id: "er", name: "Endoplasmic reticulum", shape: "folds", size: "medium" },
        { id: "golgi", name: "Golgi apparatus", shape: "stack", size: "small" }, { id: "ribo", name: "Ribosomes", shape: "round", size: "tiny", many: 6 },
      ],
      steps: [
        { name: "The plans", line: "The nucleus holds the DNA, with the building plan for every protein.", on: ["nucleus"] },
        { name: "The workshop", line: "Ribosomes read copies of these plans and put the proteins together.", on: ["ribo", "er"] },
        { name: "The post office", line: "The Golgi apparatus packs the proteins and sends them where they are needed.", on: ["golgi"] },
        { name: "The power stations", line: "Mitochondria turn sugar and oxygen into energy the cell can use.", on: ["mito"] },
      ],
    },
  },
  {
    id: "same-fraction", subject: "Mathematics", title: "Different fractions, same amount",
    lead: "Cut a chocolate bar into more pieces and take more of them. Do you get more chocolate?",
    scene: {
      draw: "fractions", title: "Bars of the same length cut into 2, 4 and 8 parts",
      bars: [{ id: "half", cut: 2, take: 1, name: "1/2" }, { id: "quarters", cut: 4, take: 2, name: "2/4", hidden: true }, { id: "eighths", cut: 8, take: 4, name: "4/8", hidden: true }],
      steps: [
        { name: "One of two", line: "The bar has two parts and you take one." },
        { name: "Two of four", line: "Every part is cut in two. The pieces are half as large, and you take twice as many.", set: { quarters: { hidden: false } } },
        { name: "Four of eight", line: "Cut them once more. It's still the same {eighths.percent} of the bar.", set: { eighths: { hidden: false } } },
      ],
    },
  },
  {
    id: "negative", subject: "Mathematics", title: "Adding across zero",
    lead: "In the morning it's 4 degrees below zero. How warm is it later in the day?",
    scene: {
      draw: "numberline", title: "Temperatures as jumps on a number line", from: -6, to: 6, every: 1, unit: "°C",
      points: [{ id: "now", at: -4, name: "Morning" }],
      jumps: [{ id: "up", from: -4, by: 7, hidden: true }, { id: "down", from: 3, by: -5, hidden: true }],
      steps: [
        { name: "Start at −4", line: "Below zero means to the left of it." },
        { name: "7 degrees warmer", line: "Go 7 to the right, across zero, and you're at {up.to}.", set: { up: { hidden: false }, now: { at: 3, name: "Noon" } } },
        { name: "5 degrees colder", line: "Now 5 to the left. You end at {down.to}.", set: { down: { hidden: false }, now: { at: -2, name: "Evening" } } },
      ],
    },
  },
  {
    id: "times", subject: "Mathematics", title: "23 times 14 without a calculator",
    lead: "Think of a floor that is 23 tiles long and 14 tiles wide, and cut it into easy parts.",
    scene: {
      draw: "area", title: "A rectangle of 23 by 14 cut into four parts", across: [20, 3], down: [10, 4],
      steps: [
        { name: "The large part", line: "20 times 10 makes {r1c1.value}.", on: ["r1c1"] },
        { name: "The two strips", line: "3 times 10 makes {r1c2.value}, and 20 times 4 makes {r2c1.value}.", on: ["r1c2", "r2c1"] },
        { name: "The corner", line: "3 times 4 makes {r2c2.value}.", on: ["r2c2"] },
        { name: "All together", line: "200, 30, 80 and 12 add up to {whole.value}." },
      ],
    },
  },
  {
    id: "water-cycle", subject: "Geography", title: "The way of a raindrop",
    lead: "The water in your glass has been round this circle many times.",
    scene: {
      draw: "cycle", title: "Water goes from the sea to the clouds and back", middle: "The sun drives it",
      stages: [
        { id: "sea", name: "Sea", next: "evaporates" }, { id: "air", name: "Water vapour", next: "cools down" },
        { id: "cloud", name: "Clouds", next: "rains" }, { id: "land", name: "Rivers and ground", next: "flows back" },
      ],
      steps: [
        { name: "Up", line: "The sun warms the sea, and water rises as a gas you can't see.", on: ["sea", "air"] },
        { name: "Into clouds", line: "High up it's cold, so the gas turns back into tiny drops.", on: ["air", "cloud"] },
        { name: "Down and back", line: "The drops get heavy and fall as rain. Rivers and the ground take the water back to the sea.", on: ["cloud", "land", "land.next"] },
      ],
    },
  },
  {
    id: "footprint", subject: "Biology", title: "How much water goes into our food",
    lead: "Litres of water it takes to produce one kilogram.",
    scene: {
      draw: "bars", title: "Litres of water for one kilogram of six foods", unit: "l",
      bars: [{ id: "beef", name: "Beef", value: 15400, key: true }, { id: "cheese", name: "Cheese", value: 5060 }, { id: "rice", name: "Rice", value: 2500 }, { id: "bread", name: "Bread", value: 1610 }, { id: "potato", name: "Potatoes", value: 290 }, { id: "tomato", name: "Tomatoes", value: 214 }],
      steps: [
        { name: "Meat", line: "Beef needs by far the most, mainly to grow what the cattle eat.", on: ["beef"] },
        { name: "Grain", line: "Rice and bread stay below 3,000 litres.", on: ["rice", "bread"] },
        { name: "Vegetables", line: "Potatoes and tomatoes get by with less than 300.", on: ["potato", "tomato"] },
      ],
    },
  },
];

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The slide as the model writes it. */
export const slideOf = ({ title, lead, caption, takeaway, scene, lang }: SceneExample) =>
  `<section data-slide class="concept_diagram"${lang ? ` lang="${lang}"` : ""}>
<h1>${escape(title)}</h1>
<p class="lead">${escape(lead)}</p>
<div class="body">
<figure>
<script type="application/json" class="scene">
${JSON.stringify(scene).replace(/</g, "\\u003c")}
</script>
${caption ? `<figcaption>${escape(caption)}</figcaption>\n` : ""}</figure>
${takeaway ? `<p class="takeaway">${escape(takeaway)}</p>\n` : ""}</div>
</section>`;
