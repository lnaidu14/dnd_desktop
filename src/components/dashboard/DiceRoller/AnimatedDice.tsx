import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { Button, Text } from "@mantine/core";
import type { BonusDice, DiceRollMode } from "@/utils/dice";

interface AnimatedDiceProps {
  rolls: number[];
  count: number;
  modifier: number;
  targetResult: number;
  diceType: string;
  mode: DiceRollMode;
  keptRoll?: number;
  bonusDice?: BonusDice;
  onClose: () => void;
}

export default function AnimatedDice({
  rolls,
  count,
  modifier,
  targetResult,
  diceType,
  mode,
  keptRoll,
  bonusDice,
  onClose,
}: AnimatedDiceProps) {
  const [isSpinning, setIsSpinning] = useState(true);

  const [displayNumbers, setDisplayNumbers] = useState<(number | string)[]>(
    () => rolls.map(() => "?"),
  );

  useEffect(() => {
    const max = parseInt(diceType, 10);

    const interval = setInterval(() => {
      setDisplayNumbers(rolls.map(() => Math.floor(Math.random() * max) + 1));
    }, 60);

    const timeout = setTimeout(() => {
      clearInterval(interval);
      setIsSpinning(false);
      setDisplayNumbers(rolls);
    }, 1500);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [rolls, diceType]);

  const dieSize =
    rolls.length <= 5
      ? 120
      : rolls.length <= 10
        ? 100
        : rolls.length <= 20
          ? 80
          : 60;

  const numberSize = rolls.length <= 10 ? 36 : rolls.length <= 20 ? 28 : 22;

  const diceGap = rolls.length > 20 ? "0.5rem" : "1rem";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        boxSizing: "border-box",
        backgroundColor: "rgba(0, 0, 0, 0.85)",
        backdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 99999,
        padding: "2rem",
        overflow: "auto",
      }}
    >
      <div
        style={{
          textAlign: "center",
          width: "100%",
        }}
      >
        <h2
          style={{
            color: "#aaa",
            textTransform: "uppercase",
            letterSpacing: "2px",
            marginBottom: "2rem",
          }}
        >
          Rolling {count}D{diceType}
          {mode === "normal" ? "" : ` (${mode})`}
        </h2>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            gap: diceGap,
            flexWrap: "wrap",
            width: "100%",
            margin: "0 auto 2rem auto",
            boxSizing: "border-box",
          }}
        >
          {displayNumbers.map((number, index) => (
            <motion.div
              key={index}
              animate={
                isSpinning
                  ? {
                      x: [0, -12, 12, -12, 12, -6, 6, 0],
                      y: [0, 8, -12, 10, -6, 8, 0],
                      rotate: [0, -15, 20, -20, 15, 0],
                    }
                  : {
                      scale: [1, 1.3, 1],
                    }
              }
              transition={
                isSpinning
                  ? {
                      repeat: Infinity,
                      duration: 0.4,
                      ease: "easeInOut",
                      delay: index * 0.03,
                    }
                  : {
                      duration: 0.3,
                    }
              }
              style={{
                width: `${dieSize}px`,
                height: `${dieSize}px`,
                flex: `0 0 ${dieSize}px`,
                background: isSpinning
                  ? "linear-gradient(135deg, #2c2c2c, #1a1a1a)"
                  : "linear-gradient(135deg, #8a2be2, #4b0082)",
                border: isSpinning ? "2px solid #555" : "3px solid #d4af37",
                borderRadius: rolls.length > 20 ? "12px" : "24px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                boxShadow: isSpinning
                  ? "none"
                  : "0 0 30px rgba(138, 43, 226, 0.6)",
                boxSizing: "border-box",
              }}
            >
              <span
                style={{
                  fontSize: `${numberSize}px`,
                  fontWeight: "bold",
                  color: "#fff",
                }}
              >
                {number}
              </span>
            </motion.div>
          ))}
        </div>

        {!isSpinning && (
          <motion.div
            initial={{
              opacity: 0,
              y: 15,
            }}
            animate={{
              opacity: 1,
              y: 0,
            }}
            style={{
              marginBottom: "2.5rem",
            }}
          >
            <Text
              size="xl"
              fw={700}
              color="white"
              style={{
                fontSize: "32px",
              }}
            >
              Total: {targetResult}
            </Text>

            <Text size="sm" color="dimmed" mt={4}>
              {mode === "normal"
                ? rolls.join(" + ")
                : `${rolls.join(" / ")} (${mode}, kept ${keptRoll})`}
              {modifier >= 0
                ? ` + ${modifier}`
                : ` - ${Math.abs(modifier)}`}{" "}
              mod
              {bonusDice && ` ${bonusDice.sign === 1 ? "+" : "-"} ${bonusDice.count}d${bonusDice.dieType} (${bonusDice.rolls.join(" + ")})`}
            </Text>
          </motion.div>
        )}

        {!isSpinning && (
          <motion.div
            initial={{
              opacity: 0,
              y: 10,
            }}
            animate={{
              opacity: 1,
              y: 0,
            }}
          >
            <Button color="violet" size="md" onClick={onClose}>
              Accept Fate
            </Button>
          </motion.div>
        )}
      </div>
    </motion.div>
  );
}
