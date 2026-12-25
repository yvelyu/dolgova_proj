#ifndef ARM3_H
#define ARM3_H

/* Размеры и декартовы координаты в сантиметрах, углы в градусах. */
typedef struct {
    double l1, l2, l3;  /* высота плеча, длина плеча, длина предплечья */
} Arm;

typedef struct {
    double x, y, z;
} Point;

typedef struct {
    double base, shoulder, elbow;
} Angles;

typedef enum {
    ARM_OK,
    ARM_UNREACHABLE,
    ARM_INVALID
} ArmStatus;

/* Ветвь с углом локтя от 0 до 180 градусов. При ошибке out не меняется. */
ArmStatus arm_inverse(Arm arm, Point target, Angles *out);
Point arm_forward(Arm arm, Angles angles);

#endif
