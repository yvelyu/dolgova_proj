#include "arm3.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static int checks;

#define CHECK(expr) do { \
    ++checks; \
    if (!(expr)) { \
        fprintf(stderr, "Line %d failed: %s\n", __LINE__, #expr); \
        exit(EXIT_FAILURE); \
    } \
} while (0)

static Angles check_target(Arm arm, Point target)
{
    Angles q;
    CHECK(arm_inverse(arm, target, &q) == ARM_OK);
    CHECK(q.elbow >= 0.0 && q.elbow <= 180.0);
    Point p = arm_forward(arm, q);
    CHECK(hypot(hypot(p.x - target.x, p.y - target.y), p.z - target.z) < 1e-9);
    return q;
}

int main(void)
{
    const Arm arm = {12, 20, 18};
    Angles q = check_target(arm, (Point){24, 18, 32});
    CHECK(fabs(q.base - 36.8698976458) < 1e-8);
    CHECK(fabs(q.shoulder - 16.2602047083) < 1e-8);
    CHECK(fabs(q.elbow - 36.8698976458) < 1e-8);
    q = check_target(arm, (Point){-12, 16, 24});
    CHECK(fabs(q.base - 126.8698976458) < 1e-8);
    CHECK(fabs(q.shoulder + 17.3878935183) < 1e-8);
    CHECK(fabs(q.elbow - 104.4775121859) < 1e-8);

    /* Расстояние от плеча до цели должно лежать в диапазоне от 2 до 38 см. */
    q = check_target(arm, (Point){0, 0, 50});
    CHECK(q.base == 0 && q.elbow == 0);
    q = check_target(arm, (Point){2, 0, 12});
    CHECK(fabs(q.shoulder) < 1e-9 && fabs(q.elbow - 180) < 1e-9);
    check_target(arm, (Point){0, 0, -5});
    check_target(arm, (Point){-38, 0, 12});
    check_target((Arm){12, 18, 20}, (Point){0, -2, 12});
    CHECK(arm_inverse(arm, (Point){0, 0, 12}, &q) == ARM_UNREACHABLE);
    CHECK(arm_inverse(arm, (Point){1, 0, 12}, &q) == ARM_UNREACHABLE);
    CHECK(arm_inverse(arm, (Point){39, 0, 12}, &q) == ARM_UNREACHABLE);
    CHECK(arm_inverse(arm, (Point){1.99, 0, 12}, &q) == ARM_UNREACHABLE);
    CHECK(arm_inverse(arm, (Point){38.01, 0, 12}, &q) == ARM_UNREACHABLE);

    /* Только при равных длинах конец сложенной руки совпадает с плечом. */
    q = check_target((Arm){12, 20, 20}, (Point){0, 0, 12});
    CHECK(q.base == 0 && q.shoulder == 0 && q.elbow == 180);
    CHECK(arm_inverse(arm, (Point){NAN, 1, 2}, &q) == ARM_INVALID);
    CHECK(arm_inverse((Arm){12, 0, 18}, (Point){1, 2, 3}, &q) == ARM_INVALID);
    CHECK(arm_inverse(arm, (Point){1, 2, 3}, NULL) == ARM_INVALID);

    /* Сравниваем положения, поскольку одна точка допускает разные углы. */
    for (int base = -180; base < 180; base += 30) {
        for (int shoulder = -90; shoulder <= 90; shoulder += 15) {
            for (int elbow = 0; elbow <= 180; elbow += 15) {
                Point p = arm_forward(arm, (Angles){base, shoulder, elbow});
                check_target(arm, p);
            }
        }
    }
    printf("OK: %d checks\n", checks);
    return EXIT_SUCCESS;
}
