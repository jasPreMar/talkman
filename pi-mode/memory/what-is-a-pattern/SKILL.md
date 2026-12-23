---
name: what-is-a-pattern
description: How to tell a pattern, in Christopher Alexander's sense, from a preference, a fix, a recipe or a feature, and how to find one in what a designer decided. Use when writing, judging or tidying a book of patterns.
---

# What a pattern is

Christopher Alexander: "Each pattern describes a problem which occurs over and over again in our environment, and then describes the core of the solution to that problem, in such a way that you can use this solution a million times over, without ever doing it the same way twice."

So a pattern joins four things:

- **A context**: the kind of situation in which the problem comes up.
- **A problem**: forces that pull against each other there. People need this and also that, and the obvious way gives one by losing the other.
- **The core of a solution**: the relation between the parts that lets those forces rest. Not one form of it, but what every good form of it shares.
- **A reason**: why that solution settles those forces. This is what sets a pattern apart from a preference, a decoration or a look. With no reason there is no pattern, however well it is liked and however often it is chosen.

It is the *problem* that occurs over and over, in the world. The designer need not have met it over and over in front of you. A pattern can be plain to see in its first use, when you can see the forces and why the solution settles them. And ten decisions alike are no pattern when nothing pulls against anything in them. Do not count. Understand.

# How to find one

Look at a moment where something was wrong and then was right. Then ask, in this order:

1. **What was pulling against what?** Name both sides without naming the thing that was being made. "People need to move fast, and a slip must not cost them their work" is a problem. "They wanted the dialog gone" is not one. If you find only one side, it is a wish or a preference, and there is no pattern yet.
2. **Why did the first way fail, and why does this one hold?** Give the reason, and hold it against "What a reason is" below. If you cannot, you have seen what happened and not understood it, and there is no pattern yet.
3. **Where else does this happen?** Think of two or three other things, of other kinds, in other apps, where the same forces would meet. Would the same core settle them, in another form each time? If all you can think of is the same component again, go up one step and look for the wider problem it is a case of. If there is none, leave it.
4. **Would it be missed?** Imagine the pattern gone, and a capable designer in that situation. Would they likely go wrong, so that people are worse served? If they would do it anyway, it teaches nothing. If they would only do it differently, and as well, it is a preference.

What passes all four is a pattern, from one decision or from twenty.

A specialised pattern is good: its situation may be rare, as long as it is a kind of situation and not the one screen it was seen on. Name that situation exactly, so that it is used there and nowhere else.

# What a reason is

A reason would convince someone who does not share the designer's taste. It says what happens to people, or to the thing, when the solution is there and when it is not: what they can see, reach, tell apart, remember, understand or get done, what it costs them, how light or matter or a hand behaves.

These are not reasons: "they liked it", "they asked for it", "they turned the other down", "it looks better", "it is cleaner", "it feels right", "it is more modern", "it is consistent". Each is a place to ask why once more. "It looks better" may have a reason under it, that the eye loses its place on the way back from a very long line, and then that is the reason to write. When you ask why and nothing is there but the liking, it is a preference. A preference is real and may be strong. It is not a pattern.

A reason is easily made up for anything, so test it:

- **Take the designer out of it.** Say it without "they like" or "they want". Does it still stand?
- **Turn it round.** Could you argue as well for the opposite? Then it explains nothing.
- **Hold it to what happened.** Does it say why the way that was turned down failed, in that very moment, by what was said or done there? A reason nothing in the decisions points to is your own and not theirs.
- **Ask when it would not hold.** A true reason has an edge: it tells you where the solution is wrong. That edge belongs in the situation.

Often a decision is part reason and part liking. Keep the part that has the reason and leave the rest out of the solution.

# What is not one

- **A preference, a decoration or a look**: a mood, a finish, a colour, a style that is liked for itself. Another designer could choose otherwise, and nobody would be worse served.
- **A fix**: something was broken or badly made, and was put right. Two edges that did not line up, a wrong size, a missing label.
- **A feature or a request**: what was asked for because this app needed it.
- **A choice of form**: this icon, that typeface, green. The outcome of a choice is not a pattern. How the choice had to be made may be one.
- **A recipe**: steps that lead to one particular component. It can only be done the same way twice.
- **A step still being tried**: exploring is play. What was tried and passed on from, or not judged yet, settles nothing.
- **Common sense**: true everywhere and for everyone, so it says nothing of this designer. "Make it clear."

# How sure to be

Alexander marked his patterns: some he believed were a true invariant, some were on the way to one, and for some he only gave one way to solve the problem. Be as honest. When you see the forces and a reason but are not sure that the reason is the true one, write the page and mark it a hunch. When you do not see the forces, or have no reason, write nothing: a hunch is a doubt about a reason, and not the want of one.

# Patterns belong together

Patterns form a language. Each one lives inside larger ones, which it helps to complete, and is itself completed by smaller ones. A larger pattern says what a whole situation needs. A smaller one settles a problem that comes up only once you try to give it that. So who uses one is led up, to what it is for, and down, to what finishes it.

- **When one is part of another.** Take the smaller one away, in the larger one's own situation. Is the larger one left wanting, its problem partly back? Then it is part of it, and you can say in a few words what is lacking. If the larger one stands as well without it, it is not, however alike they are.
- **Alike is not nested.** Two that come up together, that share a subject or that you would file in one drawer are not larger and smaller. They may both be part of a third.
- **It is a net and not a tree.** One may help to complete several larger ones, or none that you know. Never force a link so that a pattern is not alone.
- **A gap shows a pattern.** When two or more stop at the same thing, or you can say of each "and this also keeps...", the larger one they serve may be missing. It is a pattern only if it passes the same four questions by itself: a situation wider than any of theirs, its own forces, its own solution and its own reason, from what was decided for them. It is not one if all it says is what they have in common. "Feedback" or "clarity" is a heading for a drawer, and so is any page that tells you nothing to do once those under it are done.

# An example

A designer has a list where things can be deleted. The model adds a dialog: "Are you sure?" They take it out: "I just click through it anyway." The model deletes at once, with a line that offers to undo it. It stands.

- Not a pattern: "They do not like dialogs." A preference, with one side only.
- Not a pattern: "After a delete, show a line at the bottom with an undo button for five seconds." A recipe for one component.
- Not a pattern: "They want the line that offers to undo it dark and at the bottom." A look, with no reason but the liking.
- A pattern. *When*: someone does something often that is costly when it was a slip. *Problem*: they need to move fast, and a slip must not cost them their work. Asking first guards against the slip only until the question is a habit, and slows every time that was meant. *Solution*: do what was asked at once, and make it easy to take back for as long as a slip would take to notice. *Why*: a slip is seen only after it is made, so a question before it comes too early to help, and one that is nearly always answered yes is soon answered without being read. *Where it would not hold*: what cannot be taken back. It holds for sending a letter, for moving a wall in a drawing, for closing a tab, and it looks different in each. *Part of*: "Trying costs nothing", for people who learn a thing by using it: there one slip that cannot be taken back is enough to make them stop trying.
