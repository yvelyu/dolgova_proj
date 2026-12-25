#include "arm3.h"

#include <errno.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>

static int solve(Arm arm, Point target)
{
    Angles q;
    const ArmStatus status = arm_inverse(arm, target, &q);
    if (status == ARM_INVALID) {
        fprintf(stderr, "Invalid geometry. Use L1 >= 0, L2 > 0, L3 > 0.\n");
        return 2;
    }
    printf("Target (cm)   (%g, %g, %g)\n", target.x, target.y, target.z);
    if (status == ARM_UNREACHABLE) {
        puts("Target is outside the workspace.");
        return 1;
    }

    /* Проверяем углы до округления для вывода. */
    const Point p = arm_forward(arm, q);
    const double error = hypot(hypot(p.x - target.x, p.y - target.y), p.z - target.z);
    printf("Angles (deg)  base = %.4f, shoulder = %.4f, elbow = %.4f\n",
           q.base, q.shoulder, q.elbow);
    printf("Check (cm)    (%.4f, %.4f, %.4f)\n", p.x, p.y, p.z);
    printf("Error (cm)    %.3g\n", error);
    return 0;
}

int main(int argc, char **argv)
{
    Arm arm = {12.0, 20.0, 18.0};
    if (argc == 1) {
        int first = solve(arm, (Point){24.0, 18.0, 32.0});
        puts("");
        int second = solve(arm, (Point){-12.0, 16.0, 24.0});
        return first ? first : second;
    }
    if (argc != 4 && argc != 7) {
        fprintf(stderr, "Usage: %s [X Y Z [L1 L2 L3]] (cm)\n", argv[0]);
        return 2;
    }
    double v[6];
    for (int i = 1; i < argc; ++i) {
        char *end;
        errno = 0;
        v[i-1] = strtod(argv[i], &end);
        if (errno == ERANGE || end == argv[i] || *end != '\0' || !isfinite(v[i-1])) {
            fprintf(stderr, "Invalid number: %s\n", argv[i]);
            return 2;
        }
    }
    if (argc == 7) {
        arm = (Arm){v[3], v[4], v[5]};
    }
    return solve(arm, (Point){v[0], v[1], v[2]});
}
