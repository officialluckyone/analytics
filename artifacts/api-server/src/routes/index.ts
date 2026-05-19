import { Router, type IRouter } from "express";
import healthRouter from "./health";
import clientsRouter from "./clients";
import authRouter from "./auth";
import analyticsRouter from "./analytics";
import storageRouter from "./storage";
import teamRouter from "./team";
import meRouter from "./me";

const router: IRouter = Router();

router.use(healthRouter);
router.use(storageRouter);
router.use("/me", meRouter);
router.use("/team", teamRouter);
router.use("/clients", clientsRouter);
router.use("/auth", authRouter);

// Analytics sub-routes mounted under /clients/:id to share the client ID param
router.use("/clients/:id", analyticsRouter);

export default router;
